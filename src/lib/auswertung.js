'use strict';

// Kennzahlen für management.demokrator.org → Analytics.
// Zeiträume: live (letzte 30 Minuten, „jetzt online“ = in den letzten 5 Minuten aktiv), heute, 7t, 30t, 1j.
// Ein Besuch = ein Besucher an einem Tag (Tages-Kennzeichen, siehe lib/statistik.js).

const { tagVon, ZONE } = require('./statistik');

const TAG_MS = 86400000;
const STUNDE = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: 'numeric', hourCycle: 'h23' });
const stunde = (ms) => Number(STUNDE.formatToParts(new Date(ms)).find((t) => t.type === 'hour').value);

function rahmen(z, jetzt) {
  const heute = tagVon(jetzt);
  if (z === 'live') return { abTag: tagVon(jetzt - 3600000), abMs: jetzt - 30 * 60000 };
  if (z === 'heute') return { abTag: heute, abMs: null };
  const tage = z === '7t' ? 7 : z === '30t' ? 30 : 365;
  return { abTag: tagVon(jetzt - (tage - 1) * TAG_MS), abMs: null, tage };
}

/** Eimer für den Verlauf: Schlüssel + Beschriftung */
function eimer(z, jetzt, r) {
  if (z === 'live') return Array.from({ length: 30 }, (_, i) => ({ k: 29 - i, label: i === 29 ? 'jetzt' : `−${29 - i} min` }));
  if (z === 'heute') return Array.from({ length: stunde(jetzt) + 1 }, (_, h) => ({ k: h, label: `${String(h).padStart(2, '0')} Uhr` }));
  if (z === '1j') {
    const liste = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(jetzt);
      const k = tagVon(new Date(d.getFullYear(), d.getMonth() - i, 15).getTime()).slice(0, 7);
      liste.push({ k, label: new Date(`${k}-15`).toLocaleDateString('de-DE', { month: 'short', year: '2-digit' }) });
    }
    return liste;
  }
  return Array.from({ length: r.tage }, (_, i) => {
    const k = tagVon(jetzt - (r.tage - 1 - i) * TAG_MS);
    return { k, label: new Date(`${k}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' }) };
  });
}

const zaehle = (liste, schluessel, wert = () => 1) => {
  const m = new Map();
  for (const x of liste) {
    const k = schluessel(x);
    if (k == null) continue;
    const e = m.get(k) || { aufrufe: 0, besucher: new Set() };
    e.aufrufe += wert(x);
    e.besucher.add(`${x.tag}|${x.besucher}`);
    m.set(k, e);
  }
  return m;
};
const top = (m, n = 10, extra = () => ({})) =>
  [...m.entries()]
    .map(([k, e]) => ({ name: k, aufrufe: e.aufrufe, besucher: e.besucher.size, ...extra(k, e) }))
    .sort((a, b) => b.besucher - a.besucher || b.aufrufe - a.aufrufe)
    .slice(0, n);

async function analytics(z) {
  const jetzt = Date.now();
  const r = rahmen(z, jetzt);
  const where = { tag: { $gte: r.abTag } };
  if (r.abMs) where.zuletzt = { $gte: r.abMs };
  const zeilen = (
    await strapi.db.query('api::besuch.besuch').findMany({
      where,
      select: ['art', 'tag', 'start', 'zuletzt', 'pfad', 'quelle', 'land', 'region', 'stadt', 'lat', 'lon', 'geraet', 'besucher'],
    })
  ).map((x) => ({ ...x, start: Number(x.start), zuletzt: Number(x.zuletzt), lat: x.lat == null ? null : Number(x.lat), lon: x.lon == null ? null : Number(x.lon) }));

  const seiten = zeilen.filter((x) => x.art === 'seite');
  const befragungen = zeilen.filter((x) => x.art === 'befragung');

  // Besuche (Besucher je Tag) mit Verweildauer = letzte Aktivität − erster Aufruf
  const besuche = new Map();
  for (const x of seiten) {
    const k = `${x.tag}|${x.besucher}`;
    const b = besuche.get(k) || { start: x.start, ende: x.zuletzt, seiten: 0, quelle: x.quelle, tag: x.tag, besucher: x.besucher };
    if (x.start < b.start) b.quelle = x.quelle; // Quelle des ersten Aufrufs zählt
    b.start = Math.min(b.start, x.start);
    b.ende = Math.max(b.ende, x.zuletzt);
    b.seiten++;
    besuche.set(k, b);
  }
  const dauern = [...besuche.values()].map((b) => (b.ende - b.start) / 1000).sort((a, b) => a - b);
  const mitte = dauern.length ? dauern[Math.floor(dauern.length / 2)] : 0;
  const schnitt = dauern.length ? dauern.reduce((s, d) => s + d, 0) / dauern.length : 0;

  // Verlauf
  const e = eimer(z, jetzt, r);
  const schluessel = (x, zeit) =>
    z === 'live' ? Math.floor((jetzt - zeit) / 60000) : z === 'heute' ? stunde(zeit) : z === '1j' ? x.tag.slice(0, 7) : x.tag;
  const verlauf = e.map((b) => ({ ...b, besucher: new Set(), aufrufe: 0, befragungen: 0 }));
  const idx = new Map(verlauf.map((b, i) => [b.k, i]));
  for (const x of seiten) {
    if (z === 'live') {
      // aktiv in jeder Minute zwischen Aufruf und letzter Aktivität
      for (let m = Math.floor((jetzt - x.zuletzt) / 60000); m <= Math.min(29, Math.floor((jetzt - x.start) / 60000)); m++) {
        const i = idx.get(m);
        if (i != null) verlauf[i].besucher.add(x.besucher);
      }
      const i = idx.get(schluessel(x, x.start));
      if (i != null) verlauf[i].aufrufe++;
      continue;
    }
    const i = idx.get(schluessel(x, x.start));
    if (i == null) continue;
    verlauf[i].besucher.add(`${x.tag}|${x.besucher}`);
    verlauf[i].aufrufe++;
  }
  for (const x of befragungen) {
    const i = idx.get(schluessel(x, x.start));
    if (i != null) verlauf[i].befragungen++;
  }

  const online = new Set(seiten.filter((x) => x.zuletzt >= jetzt - 5 * 60000).map((x) => x.besucher)).size;

  // Orte
  const orte = top(
    zaehle(seiten, (x) => (x.stadt ? `${x.stadt}|${x.region || ''}|${x.land || ''}` : null)),
    15,
  ).map((o) => {
    const [stadt, region, land] = o.name.split('|');
    const p = seiten.find((x) => x.stadt === stadt && x.lat != null);
    return { stadt, region: region || null, land: land || null, besucher: o.besucher, aufrufe: o.aufrufe, lat: p?.lat ?? null, lon: p?.lon ?? null };
  });
  // Kartenpunkte: je Gebiet (Stadt, sonst auf 0,1° gerundet), live = in den letzten 5 Minuten aktiv
  const gebiete = new Map();
  for (const x of seiten) {
    if (x.lat == null || x.lon == null) continue;
    const k = x.stadt ? `${x.stadt}|${x.region || ''}|${x.land || ''}` : `${x.lat.toFixed(1)}|${x.lon.toFixed(1)}`;
    let g = gebiete.get(k);
    if (!g) {
      g = { lat: x.lat, lon: x.lon, stadt: x.stadt || null, region: x.region || null, land: x.land || null, besucher: new Set(), live: new Set() };
      gebiete.set(k, g);
    }
    g.besucher.add(x.besucher);
    if (x.zuletzt >= jetzt - 5 * 60000) g.live.add(x.besucher);
  }
  const punkte = [...gebiete.values()]
    .map((g) => ({ ...g, besucher: g.besucher.size, live: g.live.size }))
    .sort((a, b) => b.besucher - a.besucher);

  return {
    zeitraum: z,
    stand: new Date(jetzt).toISOString(),
    online,
    besucher: z === 'live' ? new Set(seiten.map((x) => x.besucher)).size : besuche.size,
    aufrufe: seiten.length,
    seitenJeBesuch: besuche.size ? seiten.length / besuche.size : 0,
    verweildauer: { schnitt: Math.round(schnitt), median: Math.round(mitte) },
    befragungen: befragungen.length,
    verlauf: verlauf.map((b) => ({ label: b.label, besucher: b.besucher.size, aufrufe: b.aufrufe, befragungen: b.befragungen })),
    seiten: top(zaehle(seiten, (x) => x.pfad || '/'), 12),
    // Woher: je Besuch die Quelle des ersten Aufrufs (Klicks innerhalb der Website zählen nicht)
    quellen: top(zaehle([...besuche.values()], (b) => b.quelle || 'Direkt', (b) => b.seiten), 10),
    orte,
    punkte: punkte.slice(0, 2000),
    laender: top(zaehle(seiten, (x) => x.land || '??'), 10),
    // Ortsdienst: Anteil der Aufrufe mit bekanntem Land (0 → KAMATA_URL/KAMATA_KEY fehlen oder Kamata antwortet nicht)
    ortsdienst: { mitOrt: seiten.filter((x) => x.land).length, gesamt: seiten.length, eingerichtet: !!process.env.KAMATA_URL },
    // Letzte Aktivität (ohne Kennzeichen): jüngste Seitenaufrufe nach letzter Aktivität
    letzte: [...seiten]
      .sort((a, b) => b.zuletzt - a.zuletzt)
      .slice(0, 12)
      .map((x) => ({ start: x.start, zuletzt: x.zuletzt, pfad: x.pfad, geraet: x.geraet, land: x.land || null, stadt: x.stadt || null })),
    geraete: top(zaehle(seiten, (x) => x.geraet || null), 3),
    konten: await konten(z, r, jetzt),
  };
}

/** Bürgerkonten – nur Zahlen, keine Adressen */
async function konten(z, r, jetzt) {
  const q = strapi.db.query('api::account.account');
  const ab = z === 'live' ? new Date(jetzt - 30 * 60000) : new Date(`${r.abTag}T00:00:00`);
  const [gesamt, offen, neu, newsletter, aktiv1, aktiv7, aktiv30, imZeitraum] = await Promise.all([
    q.count({ where: { status: 'verified' } }),
    q.count({ where: { status: 'pending' } }),
    q.count({ where: { status: 'verified', verifiedAt: { $gte: ab } } }),
    q.count({ where: { status: 'verified', newsletter: true } }),
    q.count({ where: { status: 'verified', lastLoginAt: { $gte: new Date(jetzt - TAG_MS) } } }),
    q.count({ where: { status: 'verified', lastLoginAt: { $gte: new Date(jetzt - 7 * TAG_MS) } } }),
    q.count({ where: { status: 'verified', lastLoginAt: { $gte: new Date(jetzt - 30 * TAG_MS) } } }),
    q.count({ where: { status: 'verified', lastLoginAt: { $gte: ab } } }),
  ]);
  return { gesamt, unbestaetigt: offen, neu, newsletter, aktiv: { tag: aktiv1, woche: aktiv7, monat: aktiv30, zeitraum: imZeitraum } };
}

/**
 * Kennzahlen je Befragung aus der Besucherstatistik (ohne Cookies, Besucher = Tages-Kennzeichen).
 * besuche: verschiedene Besucher je Tag auf der Befragungsseite (/poll/<slug>) oder mit geöffnetem Befragungsfenster
 * gestartet: davon mit geöffnetem Befragungsfenster · abgeschickt: abgeschickte Antworten (gezählt auf der Website)
 * quote: abgeschickt / besuche · seit: erster gezählter Tag
 * → { [slug]: { besuche, gestartet, abgeschickt, quote, seit } }
 */
async function befragungsKennzahlen() {
  const zeilen = await strapi.db.query('api::besuch.besuch').findMany({
    where: { befragung: { $notNull: true } },
    select: ['befragung', 'art', 'tag', 'besucher'],
  });
  const je = new Map();
  for (const z of zeilen) {
    let k = je.get(z.befragung);
    if (!k) je.set(z.befragung, (k = { besuche: new Set(), gestartet: new Set(), abgeschickt: 0, seit: z.tag }));
    const wer = `${z.tag}|${z.besucher}`;
    if (z.art === 'befragung') k.abgeschickt++;
    else {
      k.besuche.add(wer);
      if (z.art === 'geoeffnet') k.gestartet.add(wer);
    }
    if (z.tag < k.seit) k.seit = z.tag;
  }
  return Object.fromEntries(
    [...je].map(([slug, k]) => [
      slug,
      {
        besuche: k.besuche.size,
        gestartet: k.gestartet.size,
        abgeschickt: k.abgeschickt,
        quote: k.besuche.size ? Math.min(1, k.abgeschickt / k.besuche.size) : null,
        seit: k.seit,
      },
    ]),
  );
}

/** Einmalig: ältere Besuche auf /poll/<slug>/… der Befragung zuordnen */
async function befragungNachtragen() {
  const store = strapi.store({ type: 'plugin', name: 'demokrator' });
  const flag = 'fill:besuch-befragung';
  if (await store.get({ key: flag })) return;
  const db = strapi.db.query('api::besuch.besuch');
  const alt = await db.findMany({ where: { pfad: { $startsWith: '/poll/' }, befragung: { $null: true } }, select: ['id', 'pfad'] });
  let n = 0;
  for (const z of alt) {
    const m = /^\/poll\/([a-z0-9][a-z0-9-]{0,79})(\/|$)/.exec(z.pfad || '');
    if (!m) continue;
    await db.update({ where: { id: z.id }, data: { befragung: m[1] } });
    n++;
  }
  if (n) strapi.log.info(`[statistik] ${n} ältere Besuche einer Befragung zugeordnet`);
  await store.set({ key: flag, value: true });
}

module.exports = { analytics, befragungsKennzahlen, befragungNachtragen };
