'use strict';

/**
 * POST /api/statistik  (öffentlich, per sendBeacon/fetch keepalive; Text-Body mit JSON)
 *   { a: 's', p: '/pfad', r: 'referrer', q: 'utm_source', w: 1280, s: 'seitenkennung' }  Seitenaufruf
 *   { a: 'h', s: 'seitenkennung' }                                                         noch da (alle 30 s, solange sichtbar)
 *   { a: 'o', p: '/pfad', s: 'kennung', f: 'slug' }                                        Befragungsfenster geöffnet
 *   { a: 'b', p: '/pfad', s: 'kennung', f: 'slug' }                                        Befragung abgeschickt
 * f (Slug der Befragung) ist optional; auf /poll/<slug>/… ergibt er sich aus dem Pfad.
 * Antwortet immer 204 – auch bei Bots oder ungültigen Daten. Kopfzeile X-Statistik nennt nur den Grund
 * (ok, bot, herkunft, bremse, daten, fehler) – zur Fehlersuche, ohne Daten preiszugeben.
 */

const { tagVon, besucherKennung, ort, BOT, geraet, ipVon } = require('../../../lib/statistik');

const UID = 'api::besuch.besuch';
const EIGENE = /(^|\.)demokrator\.org$|\.azurestaticapps\.net$|^localhost$/;

// Bremse je IP: höchstens 240 Meldungen in 10 Minuten
const zaehler = new Map();
const zuViele = (ip) => {
  const jetzt = Date.now();
  const e = zaehler.get(ip);
  if (!e || e.bis < jetzt) {
    if (zaehler.size > 20000) zaehler.clear();
    zaehler.set(ip, { n: 1, bis: jetzt + 600000 });
    return false;
  }
  return ++e.n > 240;
};

const host = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
const text = (s, n) => (typeof s === 'string' ? s.slice(0, n) : '');
const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;
/** Slug der Befragung: aus der Meldung (f) oder aus /poll/<slug>/… */
function befragungVon(pfad, f) {
  if (typeof f === 'string' && SLUG.test(f)) return f;
  const m = /^\/poll\/([a-z0-9][a-z0-9-]{0,79})(\/|$)/.exec(pfad);
  return m ? m[1] : null;
}

module.exports = {
  async hit(ctx) {
    ctx.status = 204;
    const grund = (g) => ctx.set('X-Statistik', g);
    ctx.set('Access-Control-Expose-Headers', 'X-Statistik');
    try {
      grund(await zaehlen(ctx));
    } catch (e) {
      strapi.log.error(`statistik: ${e.message}`);
      grund('fehler');
    }
  },
};

async function zaehlen(ctx) {
  const ua = ctx.get('user-agent') || '';
  if (!ua || BOT.test(ua)) return 'bot';
  const ip = ipVon(ctx);
  if (zuViele(ip)) return 'bremse';

  let b = ctx.request.body;
  if (typeof b === 'string') {
    try {
      b = JSON.parse(b);
    } catch {
      return 'daten';
    }
  }
  if (!b || typeof b !== 'object') return 'daten';
  // Safari schickt bei sendBeacon kein (bzw. „null“ als) Origin und oft keinen Referer → dann der Hostname aus der Meldung
  const origin = ctx.get('origin');
  const herkunft = host(origin && origin !== 'null' ? origin : ctx.get('referer') || (typeof b.h === 'string' ? `https://${b.h}` : ''));
  if (!EIGENE.test(herkunft)) return 'herkunft';
  const seite = text(b.s, 32).replace(/[^\w-]/g, '');
  const jetzt = Date.now();
  const db = strapi.db.query(UID);

  if (b.a === 'h') {
    if (!seite) return 'daten';
    const tag = tagVon(jetzt);
    const e = await db.findOne({ where: { seite, tag, art: 'seite' }, select: ['id', 'start'] });
    // höchstens 30 Minuten pro Seitenaufruf zählen (vergessene Tabs)
    if (!e) return 'unbekannt';
    if (jetzt - Number(e.start) < 30 * 60 * 1000) await db.update({ where: { id: e.id }, data: { zuletzt: jetzt } });
    return 'ok';
  }
  if (b.a !== 's' && b.a !== 'b' && b.a !== 'o') return 'daten';

  const pfad = (text(b.p, 300).split(/[?#]/)[0] || '/').replace(/(.)\/$/, '$1');
  const befragung = befragungVon(pfad, b.f);
  if (b.a === 'o' && !befragung) return 'daten';
  const ref = host(text(b.r, 500));
  const utm = text(b.q, 60)
    .toLowerCase()
    .replace(/[^\w.-]/g, '');
  const quelle = utm || (ref && !EIGENE.test(ref) ? ref : null);
  const o = await ort(ip);
  await db.create({
    data: {
      art: b.a === 'b' ? 'befragung' : b.a === 'o' ? 'geoeffnet' : 'seite',
      befragung,
      tag: tagVon(jetzt),
      start: jetzt,
      zuletzt: jetzt,
      pfad,
      quelle,
      land: o?.land || null,
      region: o?.region || null,
      stadt: o?.stadt || null,
      lat: o?.lat ?? null,
      lon: o?.lon ?? null,
      geraet: geraet(ua, Number(b.w) || 0),
      besucher: await besucherKennung(ip, ua),
      seite: seite || null,
    },
  });
  return o ? 'ok' : 'ok-ohne-ort';
}
