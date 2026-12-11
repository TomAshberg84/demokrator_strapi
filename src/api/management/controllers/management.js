'use strict';

/**
 * management.demokrator.org – Anmeldung mit Passwort + Zwei-Faktor (Authenticator-App) und Auswertungen.
 *
 * POST /api/management/einrichten/start  { token }                    → { email, name, otpauth, geheimnis }
 * POST /api/management/einrichten        { token, passwort, code }    → { token, benutzer }   (Einladung abschließen)
 * POST /api/management/login             { email, passwort }          → { zwischen }           (Schritt 1)
 * POST /api/management/login/code        { zwischen, code }           → { token, benutzer }   (Schritt 2: 2FA)
 * GET  /api/management/me                                             → { benutzer }
 * GET  /api/management/analytics?zeitraum=live|heute|7t|30t|1j        → Kennzahlen (nur superadmin)
 *
 * Sitzung: HMAC-signiertes Token, 12 Stunden. Nach 5 Fehlversuchen 15 Minuten gesperrt.
 * Bürgerkonten erscheinen hier nur als Zahlen – keine E-Mail-Adressen.
 */

const crypto = require('node:crypto');
const totp = require('../../../lib/totp');
const { analytics } = require('../../../lib/auswertung');

const UID = 'api::management.management-user';
const SITZUNG_S = 12 * 3600;
const ZWISCHEN_S = 5 * 60;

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

// ---------- Passwort (scrypt) ----------
const passwortHash = (pw) => {
  const salz = crypto.randomBytes(16);
  return `scrypt$${salz.toString('base64url')}$${crypto.scryptSync(pw, salz, 64).toString('base64url')}`;
};
const passwortOk = (pw, gespeichert) => {
  const [art, salz, h] = String(gespeichert || '').split('$');
  if (art !== 'scrypt' || !salz || !h) return false;
  return gleich(crypto.scryptSync(pw, Buffer.from(salz, 'base64url'), 64).toString('base64url'), h);
};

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
    const pw = String(b.passwort || '');
    if (pw.length < 12 || pw.length > 200) return ctx.badRequest('Das Passwort braucht mindestens 12 Zeichen');
    if (!totp.pruefe(totp.entschluessle(u.totpGeheim), b.code)) return ctx.badRequest('Der Code aus der App stimmt nicht');
    await strapi.db.query(UID).update({
      where: { id: u.id },
      data: { passwortHash: passwortHash(pw), status: 'aktiv', einladungHash: null, einladungBis: null },
    });
    ctx.body = await anmelden(u);
  },

  async login(ctx) {
    if (zuViele(ctx.request.ip)) return ctx.tooManyRequests('Zu viele Versuche');
    const b = ctx.request.body || {};
    const email = String(b.email || '').trim().toLowerCase();
    const u = email ? await strapi.db.query(UID).findOne({ where: { email } }) : null;
    if (u && gesperrt(u)) return ctx.tooManyRequests('Zu viele Fehlversuche – bitte in 15 Minuten erneut versuchen');
    if (!u || u.status !== 'aktiv' || !passwortOk(String(b.passwort || ''), u.passwortHash)) {
      if (u) await fehlversuch(u);
      return ctx.badRequest('E-Mail-Adresse oder Passwort falsch');
    }
    ctx.body = { zwischen: token('m-zwischen', u.id, ZWISCHEN_S) };
  },

  async loginCode(ctx) {
    if (zuViele(ctx.request.ip)) return ctx.tooManyRequests('Zu viele Versuche');
    const b = ctx.request.body || {};
    const id = pruefeToken('m-zwischen', b.zwischen);
    const u = id ? await strapi.db.query(UID).findOne({ where: { id } }) : null;
    if (!u || u.status !== 'aktiv' || !u.totpGeheim) return ctx.badRequest('Anmeldung abgelaufen – bitte neu anmelden');
    if (gesperrt(u)) return ctx.tooManyRequests('Zu viele Fehlversuche – bitte in 15 Minuten erneut versuchen');
    if (!totp.pruefe(totp.entschluessle(u.totpGeheim), b.code)) {
      await fehlversuch(u);
      return ctx.badRequest('Der Code aus der App stimmt nicht');
    }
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

module.exports.passwortHash = passwortHash;
module.exports.sha = sha;
