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

// ---------- Vektorraum (QAnalyzer) ----------
// Eigener Schlüssel KAMATA_ANALYSE_KEY mit Freigabe „fourtytwo:demokrator#analyse“: liest zerlegte Aussagen mit Zitaten,
// aber keine Einzelantworten, keinen Ton, keine Stimm-IDs. Der allgemeine KAMATA_KEY bleibt ohne Inhaltszugriff.

class KamataFehler extends Error {
  constructor(status, detail) {
    super(`kamata ${status}: ${detail}`);
    this.status = status;
    this.detail = detail;
  }
}

function analyseBereit() {
  return !!((process.env.KAMATA_URL || '') && process.env.KAMATA_ANALYSE_KEY);
}

async function analyse(methode, slug, pfad = '', koerper = undefined, bereich = 'vektorraum') {
  const url = (process.env.KAMATA_URL || '').replace(/\/$/, '');
  const res = await fetch(`${url}/v1/fourtytwo/befragung/verwaltung/${encodeURIComponent(slug)}/${bereich}${pfad}`, {
    method: methode,
    headers: { 'x-api-key': process.env.KAMATA_ANALYSE_KEY, ...(koerper ? { 'content-type': 'application/json' } : {}) },
    body: koerper ? JSON.stringify(koerper) : undefined,
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) {
    let detail = '';
    try {
      detail = (await res.json()).detail || '';
    } catch {
      detail = '';
    }
    throw new KamataFehler(res.status, String(detail || res.statusText).slice(0, 200));
  }
  return res.json();
}

const vektorraum = {
  liste: (slug) => analyse('GET', slug),
  rechnen: (slug) => analyse('POST', slug),
  inhalt: (slug, raum) => analyse('GET', slug, `/${encodeURIComponent(raum)}`),
  loeschen: (slug, raum) => analyse('DELETE', slug, `/${encodeURIComponent(raum)}`),
  // Entweder-oder über eine Auswahl von Aussagen
  ggListe: (slug, raum) => analyse('GET', slug, `/${encodeURIComponent(raum)}/gegenueberstellungen`),
  ggStarten: (slug, raum, daten) => analyse('POST', slug, `/${encodeURIComponent(raum)}/gegenueberstellungen`, daten),
  gg: (slug, raum, gg) => analyse('GET', slug, `/${encodeURIComponent(raum)}/gegenueberstellungen/${encodeURIComponent(gg)}`),
  ggLoeschen: (slug, raum, gg) => analyse('DELETE', slug, `/${encodeURIComponent(raum)}/gegenueberstellungen/${encodeURIComponent(gg)}`),
  // Gespräch mit den Daten (Verlauf je Befragung)
  gespraech: (slug) => analyse('GET', slug, '', undefined, 'gespraech'),
  fragen: (slug, daten) => analyse('POST', slug, '', daten, 'gespraech'),
  leeren: (slug) => analyse('DELETE', slug, '', undefined, 'gespraech'),
};

module.exports = { middleware, abgleichen, einstellungen, anzahlen, auswertung, analyseBereit, vektorraum, KamataFehler };
