'use strict';

/**
 * Demokrator-Konten: Anmeldung ohne Passwort, per Code an die E-Mail-Adresse.
 *
 * POST   /api/accounts/eintragen { email, plz?, newsletter?, source?, address? } → Bestätigungslink per Mail
 * GET    /api/accounts/bestaetigen?token=…   → Adresse bestätigt (Double-Opt-in)
 * POST   /api/accounts/code    { email, plz?, newsletter?, source?, address? } → schickt einen 6-stelligen Code
 * POST   /api/accounts/verify  { email, code }  → { token, account }   (legt das Konto an bzw. meldet an)
 * GET    /api/accounts/me      Bearer-Token     → { account }
 * PUT    /api/accounts/me      { plz?, newsletter? }
 * DELETE /api/accounts/me      löscht das Konto (Daten werden entfernt)
 * GET    /api/accounts/unsubscribe?token=…     → keine E-Mails mehr (Link in jeder Mail)
 *
 * Der Code wird nur als Hash gespeichert, gilt 15 Minuten, höchstens 5 Versuche, 1 Mail pro Minute,
 * 5 pro Tag. Antworten verraten nicht, ob es eine Adresse schon gibt.
 * Das Sitzungstoken ist mit APP_KEYS signiert (HMAC) und 90 Tage gültig.
 *
 * Ohne eingerichteten Mailversand (SMTP_* in Strapi Cloud) antwortet /code mit 503.
 * Zum Testen kann ACCOUNT_LOG_CODES=true den Code stattdessen ins Strapi-Log schreiben.
 */

const crypto = require('node:crypto');
const { sende } = require('../../../lib/mail');

const UID = 'api::account.account';
const GUELTIG_MIN = 15;
const MAX_VERSUCHE = 5;
const MIN_ABSTAND_S = 60;
const MAX_MAILS_TAG = 5;
const SITZUNG_TAGE = 90;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const geheim = () => process.env.ACCOUNT_SECRET || process.env.APP_KEYS || 'demokrator-dev';
const hash = (email, code) => crypto.createHmac('sha256', geheim()).update(`${email}:${code}`).digest('hex');
const gleich = (a, b) => !!a && !!b && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const site = () => (process.env.SITE_URL || 'https://www.demokrator.org').replace(/\/$/, '');
const api = () => (process.env.PUBLIC_URL || '').replace(/\/$/, '');
const mailBereit = () => !!process.env.SMTP_HOST;
const nurLog = () => process.env.ACCOUNT_LOG_CODES === 'true';

// ---------- Sitzung ----------

function signiere(id) {
  const exp = Math.floor(Date.now() / 1000) + SITZUNG_TAGE * 86400;
  const daten = `${id}.${exp}`;
  const sig = crypto.createHmac('sha256', geheim()).update(`sitzung:${daten}`).digest('base64url');
  return `${daten}.${sig}`;
}

async function konto(ctx) {
  const m = /^Bearer (\d+)\.(\d+)\.([\w-]+)$/.exec(ctx.request.header.authorization || '');
  if (!m) return null;
  const [, id, exp, sig] = m;
  const soll = crypto.createHmac('sha256', geheim()).update(`sitzung:${id}.${exp}`).digest('base64url');
  if (!gleich(sig, soll) || Number(exp) < Date.now() / 1000) return null;
  const a = await strapi.db.query(UID).findOne({ where: { id: Number(id) } });
  return a && a.status === 'verified' ? a : null;
}

const oeffentlich = (a) => ({
  email: a.email,
  plz: a.plz || null,
  newsletter: !!a.newsletter,
  seit: a.verifiedAt,
  zugang: a.zugang === 'alle' ? 'alle' : 'teilnahme',
  befragungen: Array.isArray(a.befragungen) ? a.befragungen : [],
});

// Teilnahme: nur der Slug einer existierenden Befragung, ohne Antwort und ohne Zeitpunkt.
async function befragungPruefen(slug) {
  const s = String(slug || '').trim().slice(0, 120);
  if (!s) return null;
  const gibt = await strapi.db.query('api::survey.survey').findOne({ where: { slug: s }, select: ['id'] });
  return gibt ? s : null;
}
const mitBefragung = (liste, slug) => {
  const l = Array.isArray(liste) ? liste : [];
  return slug && !l.includes(slug) ? [...l, slug] : l;
};

// ---------- Bremse je IP (pro Prozess): höchstens 12 Anfragen in 10 Minuten ----------

const ipLog = new Map();
function zuViele(ip) {
  const jetzt = Date.now();
  const liste = (ipLog.get(ip) || []).filter((t) => jetzt - t < 10 * 60 * 1000);
  liste.push(jetzt);
  ipLog.set(ip, liste);
  if (ipLog.size > 5000) ipLog.clear();
  return liste.length > 12;
}

// ---------- Mails (Gestaltung in ../mails.js) ----------

const mails = require('../mails');

async function senden(to, mail) {
  if (!mailBereit()) {
    if (nurLog()) {
      strapi.log.info(`[konto] (ohne Mailversand) an ${to}: ${mail.subject}`);
      return;
    }
    const e = new Error('Mailversand nicht eingerichtet');
    e.code = 'KEIN_MAIL';
    throw e;
  }
  await sende({ to, ...mail });
}

// ---------- Endpunkte ----------

module.exports = {
  // Nach der Befragung: E-Mail-Adresse und PLZ eintragen, Bestätigungslink per Mail (Double-Opt-in).
  // Bis zum Klick bleibt der Status "pending"; unbestätigte Einträge löscht ein Cron nach 30 Tagen.
  // Die Antwort verrät nicht, ob es die Adresse schon gibt.
  async eintragen(ctx) {
    const b = ctx.request.body || {};
    const email = String(b.email || '').trim().toLowerCase();
    const plz = String(b.plz || '').trim();
    if (!EMAIL_RE.test(email) || email.length > 200) return ctx.badRequest('E-Mail-Adresse ungültig');
    if (plz && !/^[0-9]{5}$/.test(plz)) return ctx.badRequest('Postleitzahl ungültig');
    if (zuViele(ctx.request.ip)) return ctx.tooManyRequests('Zu viele Anfragen');

    const db = strapi.db.query(UID);
    const a = await db.findOne({ where: { email } });
    const source = String(b.source || '').slice(0, 120) || null;
    const jetzt = new Date();
    if (a?.status === 'verified') {
      // schon bestätigt: nichts ändern, keine Mail
      ctx.body = { ok: true };
      return;
    }
    // Höchstens eine Bestätigungsmail pro Minute und 5 pro Tag je Adresse
    const heute = a?.lastSentAt && new Date(a.lastSentAt).toDateString() === jetzt.toDateString();
    const darfSenden =
      !a?.lastSentAt || ((jetzt - new Date(a.lastSentAt)) / 1000 >= MIN_ABSTAND_S && !(heute && (a.sendsToday || 0) >= MAX_MAILS_TAG));
    const token = a?.token || crypto.randomBytes(24).toString('hex');
    const daten = {
      plz: plz || a?.plz || null,
      newsletter: !!b.newsletter || !!a?.newsletter,
      source: a?.source || source,
      status: 'pending',
      token,
      ...(darfSenden ? { lastSentAt: jetzt, sendsToday: heute ? (a.sendsToday || 0) + 1 : 1 } : {}),
    };
    if (a) await db.update({ where: { id: a.id }, data: daten });
    else await strapi.documents(UID).create({ data: { email, ...daten } });

    if (darfSenden) {
      try {
        const link = `${api()}/api/accounts/bestaetigen?token=${token}&a=${b.address === 'du' ? 'du' : 'Sie'}`;
        await senden(email, mails.bestaetigenMail({ link, du: b.address === 'du', site: site() }));
      } catch (e) {
        // Eintrag bleibt; die Mail kann beim nächsten Eintragen erneut verschickt werden
        strapi.log.warn(`[konto] Bestätigungsmail fehlgeschlagen: ${e.message}`);
      }
    }
    ctx.body = { ok: true };
  },

  async code(ctx) {
    const b = ctx.request.body || {};
    const email = String(b.email || '').trim().toLowerCase();
    const plz = String(b.plz || '').trim();
    const sie = b.address === 'Sie';
    if (!EMAIL_RE.test(email) || email.length > 200) return ctx.badRequest('E-Mail-Adresse ungültig');
    if (plz && !/^[0-9]{5}$/.test(plz)) return ctx.badRequest('Postleitzahl ungültig');
    if (zuViele(ctx.request.ip)) return ctx.tooManyRequests('Zu viele Anfragen');
    if (!mailBereit() && !nurLog()) {
      ctx.status = 503;
      ctx.body = { error: { status: 503, name: 'KeinMailversand', message: 'Der E-Mail-Versand ist noch nicht eingerichtet.' } };
      return;
    }

    const db = strapi.db.query(UID);
    const a = await db.findOne({ where: { email } });
    const jetzt = new Date();
    if (a?.lastSentAt) {
      const seit = (jetzt - new Date(a.lastSentAt)) / 1000;
      if (seit < MIN_ABSTAND_S) return ctx.tooManyRequests('Bitte eine Minute warten');
      const heute = new Date(a.lastSentAt).toDateString() === jetzt.toDateString();
      if (heute && (a.sendsToday || 0) >= MAX_MAILS_TAG) return ctx.tooManyRequests('Für heute zu viele Codes');
    }

    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    const heute = a?.lastSentAt && new Date(a.lastSentAt).toDateString() === jetzt.toDateString();
    const neu = !a || a.status !== 'verified';
    const befragung = await befragungPruefen(b.source);
    const daten = {
      befragungOffen: befragung || a?.befragungOffen || null,
      codeHash: hash(email, code),
      codeExpires: new Date(jetzt.getTime() + GUELTIG_MIN * 60 * 1000),
      attempts: 0,
      lastSentAt: jetzt,
      sendsToday: heute ? (a.sendsToday || 0) + 1 : 1,
    };
    // Angaben aus dem Formular gelten erst nach Bestätigung; bis dahin nur bei neuen Konten gespeichert
    if (neu) {
      Object.assign(daten, {
        plz: plz || a?.plz || null,
        newsletter: !!b.newsletter,
        source: String(b.source || '').slice(0, 120) || a?.source || null,
        status: 'pending',
      });
    }
    if (a) await db.update({ where: { id: a.id }, data: daten });
    else await strapi.documents(UID).create({ data: { email, ...daten, token: crypto.randomBytes(24).toString('hex') } });

    try {
      if (nurLog() && !mailBereit()) strapi.log.info(`[konto] Code für ${email}: ${code}`);
      await senden(email, mails.codeMail({ code, du: !sie, neu, minuten: GUELTIG_MIN, site: site() }));
    } catch (e) {
      strapi.log.error(`[konto] Mailversand fehlgeschlagen: ${e.message}`);
      return ctx.internalServerError('Mail konnte nicht gesendet werden');
    }
    ctx.body = { ok: true, neu };
  },

  async verify(ctx) {
    const b = ctx.request.body || {};
    const email = String(b.email || '').trim().toLowerCase();
    const code = String(b.code || '').replace(/\D/g, '');
    if (!EMAIL_RE.test(email) || code.length !== 6) return ctx.badRequest('Code ungültig');
    if (zuViele(ctx.request.ip)) return ctx.tooManyRequests('Zu viele Anfragen');

    const db = strapi.db.query(UID);
    const a = await db.findOne({ where: { email } });
    if (!a || !a.codeHash) return ctx.badRequest('Code ungültig');
    if ((a.attempts || 0) >= MAX_VERSUCHE) return ctx.badRequest('Zu viele Versuche – bitte einen neuen Code anfordern');
    if (!a.codeExpires || new Date(a.codeExpires) < new Date()) return ctx.badRequest('Code abgelaufen – bitte einen neuen Code anfordern');
    if (!gleich(hash(email, code), a.codeHash)) {
      await db.update({ where: { id: a.id }, data: { attempts: (a.attempts || 0) + 1 } });
      return ctx.badRequest('Code ungültig');
    }

    const neu = a.status !== 'verified';
    const jetzt = new Date();
    const token = a.token || crypto.randomBytes(24).toString('hex');
    const daten = {
      codeHash: null,
      codeExpires: null,
      attempts: 0,
      lastLoginAt: jetzt,
      token,
      befragungen: mitBefragung(a.befragungen, a.befragungOffen),
      befragungOffen: null,
    };
    if (neu) Object.assign(daten, { status: 'verified', verifiedAt: jetzt, consentAt: a.newsletter ? jetzt : null });
    const neuStand = await db.update({ where: { id: a.id }, data: daten });

    if (neu) {
      try {
        await senden(email, mails.willkommenMail({ abmelden: `${api()}/api/accounts/unsubscribe?token=${token}`, du: b.address !== 'Sie', newsletter: !!a.newsletter, site: site() }));
      } catch (e) {
        strapi.log.warn(`[konto] Willkommensmail fehlgeschlagen: ${e.message}`);
      }
    }
    ctx.body = { token: signiere(a.id), account: oeffentlich(neuStand), neu };
  },

  async me(ctx) {
    const a = await konto(ctx);
    if (!a) return ctx.unauthorized('Nicht angemeldet');
    ctx.body = { account: oeffentlich(a) };
  },

  async update(ctx) {
    const a = await konto(ctx);
    if (!a) return ctx.unauthorized('Nicht angemeldet');
    const b = ctx.request.body || {};
    const daten = {};
    if ('plz' in b) {
      const plz = String(b.plz || '').trim();
      if (plz && !/^[0-9]{5}$/.test(plz)) return ctx.badRequest('Postleitzahl ungültig');
      daten.plz = plz || null;
    }
    if ('newsletter' in b) {
      daten.newsletter = !!b.newsletter;
      if (daten.newsletter && !a.newsletter) daten.consentAt = new Date();
      if (!daten.newsletter && a.newsletter) daten.newsletterOffAt = new Date();
    }
    const neu = await strapi.db.query(UID).update({ where: { id: a.id }, data: daten });
    ctx.body = { account: oeffentlich(neu) };
  },

  // Bereits angemeldet und eine Befragung abgeschlossen: Teilnahme im Konto vermerken
  async teilnahme(ctx) {
    const a = await konto(ctx);
    if (!a) return ctx.unauthorized('Nicht angemeldet');
    const slug = await befragungPruefen((ctx.request.body || {}).befragung);
    if (!slug) return ctx.badRequest('Befragung unbekannt');
    const neu = await strapi.db.query(UID).update({ where: { id: a.id }, data: { befragungen: mitBefragung(a.befragungen, slug) } });
    ctx.body = { account: oeffentlich(neu) };
  },

  async remove(ctx) {
    const a = await konto(ctx);
    if (!a) return ctx.unauthorized('Nicht angemeldet');
    await strapi.db.query(UID).delete({ where: { id: a.id } });
    ctx.body = { ok: true };
  },

  async unsubscribe(ctx) {
    const token = String(ctx.query.token || '');
    const a = token.length >= 32 ? await strapi.db.query(UID).findOne({ where: { token } }) : null;
    if (a && a.newsletter) {
      await strapi.db.query(UID).update({ where: { id: a.id }, data: { newsletter: false, newsletterOffAt: new Date() } });
    }
    ctx.type = 'html';
    ctx.body = mails.seite({
      site: site(),
      titel: a ? 'Keine E-Mails mehr.' : 'Link ungültig.',
      text: a
        ? 'Diese Adresse bekommt keine E-Mails mehr vom Demokrator. Das Konto bleibt bestehen; löschen lässt es sich unter „Konto“.'
        : 'Dieser Link ist ungültig oder abgelaufen.',
      link: `${site()}/konto/`,
      linkText: 'Zum Konto',
    });
  },

  // Link aus der Bestätigungsmail: Adresse bestätigt (Einwilligung mit Zeitpunkt)
  async bestaetigen(ctx) {
    const token = String(ctx.query.token || '');
    const sie = ctx.query.a !== 'du';
    const db = strapi.db.query(UID);
    const a = token.length >= 32 ? await db.findOne({ where: { token } }) : null;
    if (a && a.status !== 'verified' && a.status !== 'deleted') {
      const jetzt = new Date();
      await db.update({ where: { id: a.id }, data: { status: 'verified', verifiedAt: jetzt, consentAt: jetzt } });
    }
    ctx.type = 'html';
    ctx.body = mails.seite({
      site: site(),
      titel: a ? 'Bestätigt.' : 'Link ungültig.',
      akzent: a ? 'Danke!' : undefined,
      text: a
        ? `Wir schicken ${sie ? 'Ihnen' : 'dir'} die Ergebnisse, sobald die Befragung ausgewertet ist. ${sie ? 'Ihre' : 'Deine'} Antwort bleibt anonym.`
        : 'Dieser Link ist ungültig oder abgelaufen. Unbestätigte Einträge löschen wir nach 30 Tagen.',
      link: site(),
      linkText: 'Zur Website',
    });
  },
};
