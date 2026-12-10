'use strict';

/**
 * Demokrator-Konten: Anmeldung ohne Passwort, per Code an die E-Mail-Adresse.
 *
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
});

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

// ---------- Mails ----------

const rahmen = (inhalt) => `<!doctype html><html lang="de"><body style="margin:0;background:#fafaf8;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#0f0f0f">
<div style="max-width:520px;margin:0 auto;padding:40px 24px">
<p style="font-weight:700;letter-spacing:-.01em;font-size:18px;margin:0 0 32px">demokrator</p>
${inhalt}
</div></body></html>`;

function codeMail(code, sie, neu) {
  const du = !sie;
  const zweck = neu
    ? `um ${du ? 'dein' : 'Ihr'} Demokrator-Konto anzulegen`
    : `um ${du ? 'dich' : 'sich'} beim Demokrator anzumelden`;
  const text = [
    du ? 'Hallo,' : 'Guten Tag,',
    '',
    `${du ? 'dein' : 'Ihr'} Code lautet: ${code}`,
    '',
    `${du ? 'Gib' : 'Geben Sie'} ihn ein, ${zweck}. Er ist ${GUELTIG_MIN} Minuten gültig.`,
    '',
    `Wenn ${du ? 'du' : 'Sie'} das nicht angefordert ${du ? 'hast' : 'haben'}, ${du ? 'ignoriere' : 'ignorieren Sie'} diese E-Mail einfach.`,
    '',
    'Demokrator',
    site(),
  ].join('\n');
  const html = rahmen(`<p style="font-size:16px;line-height:1.5;margin:0 0 20px">${du ? 'Dein' : 'Ihr'} Code:</p>
<p style="font-size:40px;font-weight:700;letter-spacing:.2em;margin:0 0 24px">${code}</p>
<p style="font-size:15px;line-height:1.5;color:#3a3a37;margin:0 0 16px">${du ? 'Gib' : 'Geben Sie'} ihn ein, ${zweck}. Er ist ${GUELTIG_MIN} Minuten gültig.</p>
<p style="font-size:13px;line-height:1.5;color:#6e6e6a;margin:32px 0 0">Wenn ${du ? 'du' : 'Sie'} das nicht angefordert ${du ? 'hast' : 'haben'}, ${du ? 'ignoriere' : 'ignorieren Sie'} diese E-Mail einfach.</p>`);
  return { subject: `${code} ist ${du ? 'dein' : 'Ihr'} Code für den Demokrator`, text, html };
}

function willkommenMail(token, sie, newsletter) {
  const du = !sie;
  const ab = `${api()}/api/accounts/unsubscribe?token=${token}`;
  const satz = newsletter
    ? `Wir schreiben ${du ? 'dir' : 'Ihnen'}, wenn Ergebnisse veröffentlicht werden oder eine neue Befragung startet.`
    : `E-Mails bekomm${du ? 'st du' : 'en Sie'} von uns nur, wenn ${du ? 'du dich' : 'Sie sich'} anmeld${du ? 'est' : 'en'}.`;
  const text = [
    du ? 'Hallo,' : 'Guten Tag,',
    '',
    `${du ? 'dein' : 'Ihr'} Demokrator-Konto ist eingerichtet. Dort ${du ? 'siehst du' : 'sehen Sie'} die Ergebnisse der Befragungen: ${site()}/konto/`,
    satz,
    '',
    newsletter ? `Keine E-Mails mehr: ${ab}` : '',
    'Demokrator',
  ].join('\n');
  const html = rahmen(`<p style="font-size:16px;line-height:1.5;margin:0 0 16px">${du ? 'Dein' : 'Ihr'} Demokrator-Konto ist eingerichtet. Dort ${du ? 'siehst du' : 'sehen Sie'} die Ergebnisse der Befragungen.</p>
<p style="font-size:16px;line-height:1.5;margin:0 0 16px">${satz}</p>
<p style="margin:0 0 32px"><a href="${site()}/konto/" style="display:inline-block;padding:14px 22px;border-radius:999px;background:#0f0f0f;color:#fafaf8;text-decoration:none;font-weight:600">Zum Konto</a></p>
${newsletter ? `<p style="font-size:13px;color:#6e6e6a;margin:0"><a href="${ab}" style="color:#6e6e6a">Keine E-Mails mehr</a></p>` : ''}`);
  return { subject: 'Willkommen beim Demokrator', text, html };
}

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
  await strapi.plugin('email').service('email').send({ to, ...mail });
}

// ---------- Endpunkte ----------

module.exports = {
  // Vorerst: nach der Befragung nur E-Mail-Adresse und PLZ einsammeln (ohne Code, ohne Mail).
  // Status bleibt "pending"; bestätigt wird später per Code. Antwort verrät nicht, ob es die Adresse schon gibt.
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
    if (!a) {
      await strapi.documents(UID).create({
        data: { email, plz: plz || null, newsletter: !!b.newsletter, source, status: 'pending', consentAt: jetzt, token: crypto.randomBytes(24).toString('hex') },
      });
    } else if (a.status !== 'verified') {
      await db.update({
        where: { id: a.id },
        data: { plz: plz || a.plz || null, newsletter: !!b.newsletter || !!a.newsletter, source: a.source || source, status: 'pending', consentAt: jetzt },
      });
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
    const daten = {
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
      await senden(email, codeMail(code, sie, neu));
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
    const daten = { codeHash: null, codeExpires: null, attempts: 0, lastLoginAt: jetzt, token };
    if (neu) Object.assign(daten, { status: 'verified', verifiedAt: jetzt, consentAt: a.newsletter ? jetzt : null });
    const neuStand = await db.update({ where: { id: a.id }, data: daten });

    if (neu) {
      try {
        await senden(email, willkommenMail(token, b.address === 'Sie', !!a.newsletter));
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
    ctx.body = `<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Abgemeldet – Demokrator</title>
<body style="margin:0;background:#fafaf8;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#0f0f0f"><div style="max-width:520px;margin:0 auto;padding:64px 24px">
<p style="font-weight:700;font-size:18px;margin:0 0 32px">demokrator</p>
<h1 style="font-size:32px;margin:0 0 16px">${a ? 'Keine E-Mails mehr.' : 'Link ungültig.'}</h1>
<p style="font-size:16px;line-height:1.5;color:#3a3a37">${a ? 'Diese Adresse bekommt keine E-Mails mehr vom Demokrator. Das Konto bleibt bestehen; löschen lässt es sich unter „Konto“.' : 'Dieser Link ist ungültig.'}</p>
<p><a href="${site()}/konto/" style="color:#ff5b3a">Zum Konto</a></p></div></body></html>`;
  },
};
