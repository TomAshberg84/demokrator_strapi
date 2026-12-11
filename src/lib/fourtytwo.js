'use strict';

// Abgleich der Befragungen mit fourtytwo (Sprachdienst in Kamata).
//
// Strapi ist die Quelle: Jede veröffentlichte Befragung mit „An fourtytwo senden“ wird dort angelegt bzw.
// aktualisiert (Frage, Titel, Zeitraum, Kommune als Kunde). Zurückgezogene, gelöschte oder abgeschaltete
// Befragungen werden in fourtytwo deaktiviert – nie gelöscht, die Antworten bleiben erhalten.
//
// Testbefragung: Ton und Stimmabdruck werden gespeichert (nur für eingeweihte Testpersonen, nicht öffentlich).
//
// Benötigt KAMATA_URL und KAMATA_KEY (Freigabe fourtytwo:demokrator). Ohne sie passiert nichts.

const UID = 'api::survey.survey';
const AKTIONEN = new Set(['create', 'update', 'publish', 'unpublish', 'delete', 'discardDraft']);
const WARTEN_MS = 3000;

let timer = null;
let laeuft = false;
let nochmal = false;

function basis() {
  const url = (process.env.KAMATA_URL || '').replace(/\/$/, '');
  return url && process.env.KAMATA_KEY ? `${url}/v1/fourtytwo/befragung/verwaltung` : null;
}

async function kamata(methode, pfad, daten) {
  const res = await fetch(`${basis()}${pfad}`, {
    method: methode,
    headers: { 'x-api-key': process.env.KAMATA_KEY, 'content-type': 'application/json' },
    body: daten ? JSON.stringify(daten) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`${methode} ${pfad}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

/** Was fourtytwo über eine Befragung wissen muss. */
function einstellungen(s) {
  const test = !!s.testbefragung;
  return {
    titel: s.title,
    frage: s.question,
    beginnt: s.startsAt || null,
    endet: s.endsAt || null,
    max_antworten: s.maxAnswers || null,
    aktiv: s.fourtytwo !== false,
    test,
    audio_speichern: test,
    stimmabdruck: true,
    ...(s.municipality?.slug ? { kunde: s.municipality.slug } : {}),
  };
}

async function abgleichen(strapi) {
  if (!basis()) return;
  if (laeuft) {
    nochmal = true;
    return;
  }
  laeuft = true;
  try {
    const veroeffentlicht = await strapi.documents(UID).findMany({
      status: 'published',
      populate: { municipality: { fields: ['slug'] } },
      limit: 500,
    });
    const slugs = new Set();
    for (const s of veroeffentlicht) {
      slugs.add(s.slug);
      await kamata('PUT', `/${encodeURIComponent(s.slug)}`, einstellungen(s));
    }
    // Alles in fourtytwo, was in Strapi nicht (mehr) veröffentlicht ist, abschalten
    const { befragungen } = await kamata('GET', '');
    for (const b of befragungen) {
      if (!slugs.has(b.slug) && b.aktiv) await kamata('PUT', `/${encodeURIComponent(b.slug)}`, { aktiv: false });
    }
    strapi.log.info(`[fourtytwo] ${slugs.size} Befragungen abgeglichen`);
  } catch (e) {
    strapi.log.warn(`[fourtytwo] Abgleich fehlgeschlagen: ${e.message}`);
  } finally {
    laeuft = false;
    if (nochmal) {
      nochmal = false;
      planen(strapi);
    }
  }
}

function planen(strapi) {
  clearTimeout(timer);
  timer = setTimeout(() => abgleichen(strapi), WARTEN_MS);
}

/** Middleware für strapi.documents.use: nach Änderungen an Befragungen abgleichen. */
function middleware(strapi) {
  return async (ctx, next) => {
    const ergebnis = await next();
    if (ctx.uid === UID && AKTIONEN.has(ctx.action)) planen(strapi);
    return ergebnis;
  };
}

/** Anzahl der Antworten je Befragung (Slug → Zahl) aus fourtytwo; leer, wenn Kamata nicht erreichbar ist. */
async function anzahlen() {
  if (!basis()) return {};
  try {
    const { befragungen } = await kamata('GET', '');
    return Object.fromEntries(befragungen.map((b) => [b.slug, b.antworten ?? null]));
  } catch {
    return {};
  }
}

/** Kennzahlen einer Befragung aus fourtytwo (Anzahl, Wörter, Dauer, Stimmlage als Summe, Verlauf). */
async function auswertung(slug) {
  if (!basis()) return null;
  return kamata('GET', `/${encodeURIComponent(slug)}/auswertung`);
}

module.exports = { middleware, abgleichen, einstellungen, anzahlen, auswertung };
