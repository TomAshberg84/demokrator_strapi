'use strict';

/**
 * management.demokrator.org – Anmeldung mit Passwort + Zwei-Faktor (Authenticator-App) und Auswertungen.
 *
 * POST /api/management/einrichten/start  { token }                    → { email, name, otpauth, geheimnis }
 * POST /api/management/einrichten        { token, code }              → { token, benutzer }   (App verbunden, Einladung abgeschlossen)
 * POST /api/management/login             { email }                    → { ok }  schickt einen Code per E-Mail (verrät nicht, ob es die Adresse gibt)
 * POST /api/management/login/code        { email, code, totp }        → { token, benutzer }   (Code aus der E-Mail + Code aus der App)
 * GET  /api/management/me                                             → { benutzer }
 * GET  /api/management/analytics?zeitraum=live|heute|7t|30t|1j        → Kennzahlen (nur superadmin)
 *
 * Kein Passwort. Sitzung: HMAC-signiertes Token, 12 Stunden. E-Mail-Code 10 Minuten gültig. Nach 5 Fehlversuchen 15 Minuten gesperrt.
 * Bürgerkonten erscheinen hier nur als Zahlen – keine E-Mail-Adressen.
 */

const crypto = require('node:crypto');
const totp = require('../../../lib/totp');
const { analytics } = require('../../../lib/auswertung');
const mails = require('../../account/mails');

const UID = 'api::management.management-user';
const SITZUNG_S = 12 * 3600;
const CODE_MIN = 10;
const mailCodeHash = (email, code) => crypto.createHmac('sha256', geheim()).update(`m-code:${email}:${code}`).digest('hex');

const geheim = () => process.env.MANAGEMENT_SECRET || process.env.APP_KEYS || 'demokrator-dev';
const sig = (art, daten) => crypto.createHmac('sha256', geheim()).update(`${art}:${daten}`).digest('base64url');
const gleich = (a, b) => !!a && !!b && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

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
    versuche.set(ip, { n: 1, bis: jetzt + 600000 });
    return false;
  }
  return ++e.n > 30;
};

const oeffentlich = (u) => ({ email: u.email, name: u.name || null, rolle: u.rolle, ags: u.ags || null, land: u.land || null });

async function benutzer(ctx) {
  const m = /^Bearer (.+)$/.exec(ctx.request.header.authorization || '');
  const id = m && pruefeToken('m-sitzung', m[1]);
  if (!id) return null;
  const u = await strapi.db.query(UID).findOne({ where: { id } });
  return u && u.status === 'aktiv' ? u : null;
}

async function fehlversuch(u) {
  const n = (u.fehlversuche || 0) + 1;
  await strapi.db.query(UID).update({
    where: { id: u.id },
    data: n >= 5 ? { fehlversuche: 0, gesperrtBis: new Date(Date.now() + 15 * 60000) } : { fehlversuche: n },
  });
}
const gesperrt = (u) => u.gesperrtBis && new Date(u.gesperrtBis) > new Date();

async function einladungVon(t) {
  const roh = String(t || '');
  if (roh.length < 40) return null;
  const u = await strapi.db.query(UID).findOne({ where: { einladungHash: sha(roh) } });
  if (!u || !u.einladungBis || new Date(u.einladungBis) < new Date() || u.status === 'gesperrt') return null;
  return u;
}

async function anmelden(u) {
  const neu = await strapi.db.query(UID).update({
    where: { id: u.id },
    data: { fehlversuche: 0, gesperrtBis: null, lastLoginAt: new Date(), logins: (u.logins || 0) + 1 },
  });
  return { token: token('m-sitzung', u.id, SITZUNG_S), benutzer: oeffentlich(neu) };
}

module.exports = {
  async einrichtenStart(ctx) {
    if (zuViele(ctx.request.ip)) return ctx.tooManyRequests('Zu viele Versuche');
    const u = await einladungVon((ctx.request.body || {}).token);
    if (!u) return ctx.badRequest('Einladung ungültig oder abgelaufen');
    let geheimnis = u.totpGeheim ? totp.entschluessle(u.totpGeheim) : null;
    if (!geheimnis) {
      geheimnis = totp.neuesGeheimnis();
      await strapi.db.query(UID).update({ where: { id: u.id }, data: { totpGeheim: totp.verschluessle(geheimnis) } });
    }
    ctx.body = { email: u.email, name: u.name || null, otpauth: totp.otpauth(geheimnis, u.email), geheimnis };
  },

  async einrichten(ctx) {
    if (zuViele(ctx.request.ip)) return ctx.tooManyRequests('Zu viele Versuche');
    const b = ctx.request.body || {};
    const u = await einladungVon(b.token);
    if (!u || !u.totpGeheim) return ctx.badRequest('Einladung ungültig oder abgelaufen');
    if (!totp.pruefe(totp.entschluessle(u.totpGeheim), b.code)) return ctx.badRequest('Der Code aus der App stimmt nicht');
    await strapi.db.query(UID).update({ where: { id: u.id }, data: { status: 'aktiv', einladungHash: null, einladungBis: null } });
    ctx.body = await anmelden(u);
  },

  async login(ctx) {
    if (zuViele(ctx.request.ip)) return ctx.tooManyRequests('Zu viele Versuche');
    const email = String((ctx.request.body || {}).email || '').trim().toLowerCase();
    ctx.body = { ok: true }; // immer gleiche Antwort
    const u = email ? await strapi.db.query(UID).findOne({ where: { email } }) : null;
    if (!u || u.status !== 'aktiv' || !u.totpGeheim || gesperrt(u)) return;
    if (u.codeGesendet && Date.now() - new Date(u.codeGesendet).getTime() < 60000) return; // höchstens 1 Mail pro Minute
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    await strapi.db.query(UID).update({
      where: { id: u.id },
      data: { codeHash: mailCodeHash(email, code), codeBis: new Date(Date.now() + CODE_MIN * 60000), codeGesendet: new Date() },
    });
    const site = (process.env.SITE_URL || 'https://www.demokrator.org').replace(/\/$/, '');
    if (process.env.ACCOUNT_LOG_CODES === 'true' && !process.env.SMTP_HOST) return strapi.log.info(`[management] Code für ${email}: ${code}`);
    try {
      await strapi.plugin('email').service('email').send({ to: email, ...mails.managementCodeMail({ code, minuten: CODE_MIN, site }) });
    } catch (e) {
      strapi.log.error(`[management] Code-Mail fehlgeschlagen: ${e.message}`);
    }
  },

  async loginCode(ctx) {
    if (zuViele(ctx.request.ip)) return ctx.tooManyRequests('Zu viele Versuche');
    const b = ctx.request.body || {};
    const email = String(b.email || '').trim().toLowerCase();
    const u = email ? await strapi.db.query(UID).findOne({ where: { email } }) : null;
    if (!u || u.status !== 'aktiv' || !u.totpGeheim || !u.codeHash) return ctx.badRequest('Code ungültig – bitte einen neuen anfordern');
    if (gesperrt(u)) return ctx.tooManyRequests('Zu viele Fehlversuche – bitte in 15 Minuten erneut versuchen');
    if (!u.codeBis || new Date(u.codeBis) < new Date()) return ctx.badRequest('Code abgelaufen – bitte einen neuen anfordern');
    const mailOk = gleich(mailCodeHash(email, String(b.code || '').replace(/\D/g, '')), u.codeHash);
    const appOk = totp.pruefe(totp.entschluessle(u.totpGeheim), b.totp);
    if (!mailOk || !appOk) {
      await fehlversuch(u);
      return ctx.badRequest(!mailOk ? 'Der Code aus der E-Mail stimmt nicht' : 'Der Code aus der Authenticator-App stimmt nicht');
    }
    await strapi.db.query(UID).update({ where: { id: u.id }, data: { codeHash: null, codeBis: null } });
    ctx.body = await anmelden(u);
  },

  async me(ctx) {
    const u = await benutzer(ctx);
    if (!u) return ctx.unauthorized('Nicht angemeldet');
    ctx.body = { benutzer: oeffentlich(u) };
  },

  async analytics(ctx) {
    const u = await benutzer(ctx);
    if (!u) return ctx.unauthorized('Nicht angemeldet');
    if (u.rolle !== 'superadmin') return ctx.forbidden('Nur für Super-Admins');
    const z = String(ctx.query.zeitraum || 'heute');
    if (!['live', 'heute', '7t', '30t', '1j'].includes(z)) return ctx.badRequest('Zeitraum unbekannt');
    ctx.body = await analytics(z);
  },
};

module.exports.sha = sha;
