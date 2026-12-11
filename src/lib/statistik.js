'use strict';

// Besucherstatistik ohne Cookies.
// - Kein Cookie, kein Speicher im Browser. Ein Besucher an einem Tag = Hash(Tagesschlüssel + IP + Browserkennung).
//   Der Tagesschlüssel wird zufällig erzeugt und am nächsten Tag ersetzt (der alte ist dann weg) –
//   über Tage hinweg lässt sich niemand wiedererkennen.
// - Die IP wird nie gespeichert. Ort über Kamata (/v1/geo/ip, nur Stadtgenauigkeit), kurz im Arbeitsspeicher gemerkt.

const crypto = require('node:crypto');

const ZONE = 'Europe/Berlin';
const tagVon = (ms = Date.now()) => new Intl.DateTimeFormat('sv-SE', { timeZone: ZONE }).format(new Date(ms)); // YYYY-MM-DD

let salz = null; // { tag, wert } – nur im Speicher und im Strapi-Store für Neustarts am selben Tag
async function tagesSalz() {
  const tag = tagVon();
  if (salz?.tag === tag) return salz.wert;
  const store = strapi.store({ type: 'plugin', name: 'demokrator' });
  const gespeichert = await store.get({ key: 'statistik-salz' });
  if (gespeichert?.tag === tag) salz = gespeichert;
  else {
    salz = { tag, wert: crypto.randomBytes(32).toString('hex') };
    await store.set({ key: 'statistik-salz', value: salz }); // überschreibt (= verwirft) den Schlüssel von gestern
  }
  return salz.wert;
}

async function besucherKennung(ip, ua) {
  const s = await tagesSalz();
  return crypto.createHash('sha256').update(`${s}|${ip}|${ua}`).digest('hex').slice(0, 16);
}

// ---------- Ort über Kamata ----------
const orte = new Map(); // ipHash → { ort, bis }
async function ort(ip) {
  const url = (process.env.KAMATA_URL || '').replace(/\/$/, '');
  if (!url || !ip) return null;
  const k = crypto.createHash('sha256').update(ip).digest('hex');
  const c = orte.get(k);
  if (c && c.bis > Date.now()) return c.ort;
  let o = null;
  try {
    const r = await fetch(`${url}/v1/geo/ip?ip=${encodeURIComponent(ip)}`, {
      headers: process.env.KAMATA_KEY ? { 'x-api-key': process.env.KAMATA_KEY } : {},
      signal: AbortSignal.timeout(2500),
    });
    if (r.ok) o = (await r.json()).ort || null;
  } catch {
    o = null;
  }
  if (orte.size > 5000) orte.clear();
  orte.set(k, { ort: o, bis: Date.now() + 30 * 60 * 1000 });
  return o;
}

const BOT = /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|embedly|monitor|curl|wget|python|axios|node-fetch/i;
const geraet = (ua, breite) => {
  if (/ipad|tablet/i.test(ua) || (breite >= 600 && breite < 1024 && /mobile|android/i.test(ua))) return 'tablet';
  if (/mobi|iphone|android/i.test(ua) || (breite && breite < 600)) return 'mobil';
  return 'desktop';
};

/** Erste Adresse aus X-Forwarded-For (Strapi Cloud steht hinter einem Proxy), sonst die Verbindung. */
const ipVon = (ctx) => (ctx.get('x-forwarded-for') || '').split(',')[0].trim() || ctx.request.ip;

module.exports = { tagVon, besucherKennung, ort, BOT, geraet, ipVon, ZONE };
