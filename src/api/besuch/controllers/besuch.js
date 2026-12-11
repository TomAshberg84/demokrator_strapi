'use strict';

/**
 * POST /api/statistik  (öffentlich, per sendBeacon/fetch keepalive; Text-Body mit JSON)
 *   { a: 's', p: '/pfad', r: 'referrer', q: 'utm_source', w: 1280, s: 'seitenkennung' }  Seitenaufruf
 *   { a: 'h', s: 'seitenkennung' }                                                         noch da (alle 30 s, solange sichtbar)
 *   { a: 'b', p: '/pfad', s: 'kennung' }                                                   Befragung abgeschickt
 * Antwortet immer 204 – auch bei Bots oder ungültigen Daten (verrät nichts).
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

module.exports = {
  async hit(ctx) {
    ctx.status = 204;
    const ua = ctx.get('user-agent') || '';
    const herkunft = host(ctx.get('origin') || ctx.get('referer') || '');
    if (!ua || BOT.test(ua) || !EIGENE.test(herkunft)) return;
    const ip = ipVon(ctx);
    if (zuViele(ip)) return;

    let b = ctx.request.body;
    if (typeof b === 'string') {
      try {
        b = JSON.parse(b);
      } catch {
        return;
      }
    }
    if (!b || typeof b !== 'object') return;
    const seite = text(b.s, 32).replace(/[^\w-]/g, '');
    const jetzt = Date.now();
    const db = strapi.db.query(UID);

    if (b.a === 'h') {
      if (!seite) return;
      const tag = tagVon(jetzt);
      const e = await db.findOne({ where: { seite, tag, art: 'seite' }, select: ['id', 'start'] });
      // höchstens 30 Minuten pro Seitenaufruf zählen (vergessene Tabs)
      if (e && jetzt - Number(e.start) < 30 * 60 * 1000) await db.update({ where: { id: e.id }, data: { zuletzt: jetzt } });
      return;
    }
    if (b.a !== 's' && b.a !== 'b') return;

    const pfad = (text(b.p, 300).split(/[?#]/)[0] || '/').replace(/(.)\/$/, '$1');
    const ref = host(text(b.r, 500));
    const utm = text(b.q, 60).toLowerCase().replace(/[^\w.-]/g, '');
    const quelle = utm || (ref && !EIGENE.test(ref) ? ref : null);
    const o = await ort(ip);
    await db.create({
      data: {
        art: b.a === 'b' ? 'befragung' : 'seite',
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
  },
};
