'use strict';

// Zwei-Faktor per Authenticator-App (TOTP, RFC 6238: SHA-1, 6 Ziffern, 30 s) – ohne Zusatzpaket.
// Das Geheimnis liegt nur verschlüsselt (AES-256-GCM) in der Datenbank.

const crypto = require('node:crypto');

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32(buf) {
  let bits = 0;
  let wert = 0;
  let out = '';
  for (const b of buf) {
    wert = (wert << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(wert >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(wert << (5 - bits)) & 31];
  return out;
}

function vonBase32(s) {
  let bits = 0;
  let wert = 0;
  const out = [];
  for (const c of s.replace(/=+$/, '').toUpperCase()) {
    const i = B32.indexOf(c);
    if (i < 0) continue;
    wert = (wert << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((wert >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

const neuesGeheimnis = () => base32(crypto.randomBytes(20));

function code(geheimnis, schritt) {
  const zaehler = Buffer.alloc(8);
  zaehler.writeBigUInt64BE(BigInt(schritt));
  const h = crypto.createHmac('sha1', vonBase32(geheimnis)).update(zaehler).digest();
  const o = h[h.length - 1] & 15;
  const zahl = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(zahl % 1_000_000).padStart(6, '0');
}

/** Prüft einen Code; erlaubt ±1 Zeitschritt Abweichung (Uhren). */
function pruefe(geheimnis, eingabe) {
  const c = String(eingabe || '').replace(/\D/g, '');
  if (c.length !== 6) return false;
  const jetzt = Math.floor(Date.now() / 30000);
  return [-1, 0, 1].some((d) => crypto.timingSafeEqual(Buffer.from(code(geheimnis, jetzt + d)), Buffer.from(c)));
}

const otpauth = (geheimnis, email) =>
  `otpauth://totp/${encodeURIComponent(`Demokrator Management:${email}`)}?secret=${geheimnis}&issuer=${encodeURIComponent('Demokrator Management')}&algorithm=SHA1&digits=6&period=30`;

// ---------- Verschlüsselung des Geheimnisses ----------
const schluessel = () =>
  crypto.createHash('sha256').update(`totp:${process.env.MANAGEMENT_SECRET || process.env.APP_KEYS || 'demokrator-dev'}`).digest();

function verschluessle(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', schluessel(), iv);
  const daten = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), daten].map((b) => b.toString('base64url')).join('.');
}

function entschluessle(s) {
  const [iv, tag, daten] = String(s).split('.').map((x) => Buffer.from(x, 'base64url'));
  const d = crypto.createDecipheriv('aes-256-gcm', schluessel(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(daten), d.final()]).toString('utf8');
}

module.exports = { neuesGeheimnis, pruefe, otpauth, verschluessle, entschluessle, code };
