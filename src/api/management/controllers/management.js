'use strict';

/**
 * management.demokrator.org – Anmeldung ohne Passwort: Code per E-Mail + Code aus der Authenticator-App.
 * Benutzer legt man in Strapi unter „Management → Benutzer“ an; die E-Mail-Adresse genügt.
 *
 * POST /api/management/login        { email }               → { ok, ersteinrichtung }  Code per E-Mail
 *                                                             403 „Sie sind nicht authentifiziert.“ für unbekannte/gesperrte Adressen
 * POST /api/management/login/code   { email, code, totp? }  → { token, benutzer }  (App schon verbunden: beide Codes)
 *                                                           → { einrichten, otpauth, geheimnis }  (erstes Mal: App verbinden)
 * POST /api/management/einrichten   { einrichten, totp }    → { token, benutzer }  (App verbunden)
 * GET  /api/management/me                                   → { benutzer }
 * GET  /api/management/analytics?zeitraum=live|heute|7t|30t|1j  (nur superadmin)
 *
 * Sitzung: HMAC-signiertes Token, 12 Stunden. E-Mail-Code 10 Minuten. Nach 5 Fehlversuchen 15 Minuten gesperrt.
 * Bürgerkonten erscheinen hier nur als Zahlen.
 */

const crypto = require('node:crypto');
const totp = require('../../../lib/totp');
const { analytics } = require('../../../lib/auswertung');
const mails = require('../../account/mails');
const { sende } = require('../../../lib/mail');

const UID = 'api::management.management-user';
const SITZUNG_S = 12 * 3600;
const EINRICHTEN_S = 10 * 60;
const CODE_MIN = 10;
const NICHT = 'Sie sind nicht authentifiziert.';

const geheim = () => process.env.MANAGEMENT_SECRET || process.env.APP_KEYS || 'demokrator-dev';
const sig = (art, daten) => crypto.createHmac('sha256', geheim()).update(`${art}:${daten}`).digest('base64url');
const gleich = (a, b) => !!a && !!b && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const mailCodeHash = (email, code) => crypto.createHmac('sha256', geheim()).update(`m-code:${email}:${code}`).digest('hex');

function token(art, id, dauer) {
  const daten = `${id}.${Math.floor(Date.now() / 1000) + dauer}`;
  return `${daten}.${sig(art, daten)}`;
}
function pruefeToken(art, t) {
  const m = /^(\d+)\.(\d+)\.([\w-]+)$/.exec(String(t || ''));
  if (!m || Number(m[2]) < Date.now() / 1000 || !gleich(m[3], sig(art, `${m[1]}.${m[2]}`))) return null;
  return Number(m[1]);
}

// ---------- Bremse je IP ----------
const versuche = new Map();
const zuViele = (ip) => {
  const jetzt = Date.now();
  const e = versuche.get(ip);
  if (!e || e.bis < jetzt) {
    if (versuche.size > 20000) versuche.clear();
    versuche.set(ip, { n: 1, bis: jetzt + 600000 });
    return false;
  }
  return ++e.n > 30;
};

const oeffentlich = (u) => ({ email: u.email, name: u.name || null, rolle: u.rolle, ags: u.ags || null, land: u.land || null });
const db = () => strapi.db.query(UID);
const gesperrt = (u) => u.gesperrtBis && new Date(u.gesperrtBis) > new Date();
const eingerichtet = (u) => u.status === 'aktiv' && !!u.totpGeheim;

async function benutzer(ctx) {
  const m = /^Bearer (.+)$/.exec(ctx.request.header.authorization || '');
  const id = m && pruefeToken('m-sitzung', m[1]);
  if (!id) return null;
  const u = await db().findOne({ where: { id } });
  return u && eingerichtet(u) ? u : null;
}

async function fehlversuch(u) {
  const n = (u.fehlversuche || 0) + 1;
  await db().update({
    where: { id: u.id },
    data: n >= 5 ? { fehlversuche: 0, gesperrtBis: new Date(Date.now() + 15 * 60000), codeHash: null } : { fehlversuche: n },
  });
}

async function anmelden(u) {
  const neu = await db().update({
    where: { id: u.id },
    data: { fehlversuche: 0, gesperrtBis: null, codeHash: null, codeBis: null, lastLoginAt: new Date(), logins: (u.logins || 0) + 1 },
  });
  return { token: token('m-sitzung', u.id, SITZUNG_S), benutzer: oeffentlich(neu) };
}

const nichtErlaubt = (ctx) => {
  ctx.status = 403;
  ctx.body = { error: { status: 403, name: 'NichtAuthentifiziert', message: NICHT } };
};

module.exports = {
  benutzer,

  async login(ctx) {
    if (zuViele(ctx.request.ip)) return ctx.tooManyRequests('Zu viele Versuche');
    const email = String((ctx.request.body || {}).email || '').trim().toLowerCase();
    const u = email ? await db().findOne({ where: { email } }) : null;
    if (!u || u.status === 'gesperrt') return nichtErlaubt(ctx);
    if (gesperrt(u)) return ctx.tooManyRequests('Zu viele Fehlversuche – bitte in 15 Minuten erneut versuchen');

    const ersteinrichtung = !eingerichtet(u);
    let zustellung = null;
    const kuerzlich = u.codeGesendet && Date.now() - new Date(u.codeGesendet).getTime() < 60000 && u.codeBis && new Date(u.codeBis) > new Date();
    if (!kuerzlich) {
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      await db().update({
        where: { id: u.id },
        data: { codeHash: mailCodeHash(email, code), codeBis: new Date(Date.now() + CODE_MIN * 60000), codeGesendet: new Date() },
      });
      const site = (process.env.SITE_URL || 'https://www.demokrator.org').replace(/\/$/, '');
      if (process.env.ACCOUNT_LOG_CODES === 'true' && !process.env.SMTP_HOST) strapi.log.info(`[management] Code für ${email}: ${code}`);
      else {
        try {
          zustellung = await sende({ to: email, ...mails.managementCodeMail({ code, minuten: CODE_MIN, site, ersteinrichtung }) });
        } catch (e) {
          strapi.log.error(`[management] Code-Mail fehlgeschlagen: ${e.message}`);
          return ctx.internalServerError('E-Mail konnte nicht gesendet werden');
        }
      }
    }
    ctx.body = { ok: true, ersteinrichtung, ...(zustellung?.fehler ? { smtpFehler: zustellung.fehler } : {}) };
  },

  async loginCode(ctx) {
    if (zuViele(ctx.request.ip)) return ctx.tooManyRequests('Zu viele Versuche');
    const b = ctx.request.body || {};
    const email = String(b.email || '').trim().toLowerCase();
    const u = email ? await db().findOne({ where: { email } }) : null;
    if (!u || u.status === 'gesperrt') return nichtErlaubt(ctx);
    if (gesperrt(u)) return ctx.tooManyRequests('Zu viele Fehlversuche – bitte in 15 Minuten erneut versuchen');
    if (!u.codeHash || !u.codeBis || new Date(u.codeBis) < new Date()) return ctx.badRequest('Code abgelaufen – bitte einen neuen anfordern');
    if (!gleich(mailCodeHash(email, String(b.code || '').replace(/\D/g, '')), u.codeHash)) {
      await fehlversuch(u);
      return ctx.badRequest('Der Code aus der E-Mail stimmt nicht');
    }

    if (eingerichtet(u)) {
      if (!totp.pruefe(totp.entschluessle(u.totpGeheim), b.totp)) {
        await fehlversuch(u);
        return ctx.badRequest('Der Code aus der Authenticator-App stimmt nicht');
      }
      ctx.body = await anmelden(u);
      return;
    }

    // Erstes Mal: E-Mail bestätigt → neues App-Geheimnis, App verbinden
    const geheimnis = totp.neuesGeheimnis();
    await db().update({ where: { id: u.id }, data: { totpGeheim: totp.verschluessle(geheimnis), codeHash: null, codeBis: null, fehlversuche: 0 } });
    ctx.body = { einrichten: token('m-einrichten', u.id, EINRICHTEN_S), otpauth: totp.otpauth(geheimnis, u.email), geheimnis };
  },

  async einrichten(ctx) {
    if (zuViele(ctx.request.ip)) return ctx.tooManyRequests('Zu viele Versuche');
    const b = ctx.request.body || {};
    const id = pruefeToken('m-einrichten', b.einrichten);
    const u = id ? await db().findOne({ where: { id } }) : null;
    if (!u || u.status === 'gesperrt' || !u.totpGeheim) return ctx.badRequest('Einrichtung abgelaufen – bitte neu anmelden');
    if (!totp.pruefe(totp.entschluessle(u.totpGeheim), b.totp)) return ctx.badRequest('Der Code aus der Authenticator-App stimmt nicht');
    await db().update({ where: { id: u.id }, data: { status: 'aktiv' } });
    ctx.body = await anmelden({ ...u, status: 'aktiv' });
  },

  async me(ctx) {
    const u = await benutzer(ctx);
    if (!u) return ctx.unauthorized(NICHT);
    ctx.body = { benutzer: oeffentlich(u) };
  },

  async analytics(ctx) {
    const u = await benutzer(ctx);
    if (!u) return ctx.unauthorized(NICHT);
    if (u.rolle !== 'superadmin') return ctx.forbidden('Nur für Super-Admins');
    const z = String(ctx.query.zeitraum || 'heute');
    if (!['live', 'heute', '7t', '30t', '1j'].includes(z)) return ctx.badRequest('Zeitraum unbekannt');
    ctx.body = await analytics(z);
  },
};
