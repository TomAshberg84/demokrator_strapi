'use strict';

// Importiert die Abgeordneten des Bundestags aus Wikidata (CC0) und die
// Foto-Lizenzen aus Wikimedia Commons in den Content-Type "Abgeordnete".
//
// - Abgleich über wikidataId (Upsert).
// - Überschreibt nur Import-Felder (Name, Partei, Fraktion, Wahlkreis, Commons-Foto).
//   Redaktionsfelder (photo, bio, hidden) bleiben unberührt; mit "locked" wird
//   ein Eintrag gar nicht mehr verändert.
// - Wer nicht mehr im Bundestag sitzt, wird auf active=false gesetzt, nicht gelöscht.
//
// Gleiche Logik wie scripts/transparenz.mjs im Website-Repo.

const UID = 'api::member.member';
const UA = 'demokrator-strapi/1.0 (member import; https://www.demokrator.org)';
const WAHLPERIODE = 21;
const TERM = 'Q124661964'; // 21. Deutscher Bundestag

const PARTEI_KURZ = [
  [/christlich[- ]soziale union/i, 'CSU'],
  [/christlich demokratische union|^cdu/i, 'CDU'],
  [/alternative für deutschland/i, 'AfD'],
  [/sozialdemokratische partei/i, 'SPD'],
  [/bündnis 90\/die grünen|grüne/i, 'Grüne'],
  [/die linke/i, 'Die Linke'],
  [/bündnis sahra wagenknecht/i, 'BSW'],
  [/südschleswigscher wählerverband/i, 'SSW'],
  [/freie demokratische partei/i, 'FDP'],
];
// Wikidata P21 (Geschlecht): für die Anrede in der Abgeordnetenbefragung („seiner“/„ihrer“ Politik)
const GESCHLECHT = { Q6581072: 'weiblich', Q1052281: 'weiblich', Q6581097: 'maennlich', Q2449503: 'maennlich' };

const FRAKTION = { CDU: 'CDU/CSU', CSU: 'CDU/CSU', AfD: 'AfD', SPD: 'SPD', Grüne: 'Grüne', 'Die Linke': 'Die Linke' };

const IMPORT_FIELDS = [
  'name', 'lastName', 'geschlecht', 'party', 'faction', 'constituency', 'electoralPeriod', 'active',
  'photoUrl', 'photoAuthor', 'photoLicense', 'photoLicenseUrl', 'photoSource',
];

function slugify(...teile) {
  return teile
    .filter(Boolean)
    .join(' ')
    .replace(/ß/g, 'ss')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

async function json(url, headers = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, ...headers } });
  if (!res.ok) throw new Error(`${res.status} ${url.slice(0, 120)}`);
  return res.json();
}

async function wikidata() {
  const query = `
SELECT ?p ?pLabel ?family ?partyLabel ?partyEnd ?img ?end ?district ?sex WHERE {
  ?p p:P39 ?st . ?st ps:P39 wd:Q1939555 ; pq:P2937 wd:${TERM} .
  OPTIONAL { ?st pq:P582 ?end }
  OPTIONAL { ?st pq:P768 ?d . ?d rdfs:label ?district . FILTER(LANG(?district) = "de") }
  OPTIONAL { ?p p:P102 ?ps . ?ps ps:P102 ?party . OPTIONAL { ?ps pq:P582 ?partyEnd } }
  OPTIONAL { ?p wdt:P18 ?img }
  OPTIONAL { ?p wdt:P21 ?sex }
  OPTIONAL { ?p wdt:P734 ?f . ?f rdfs:label ?family . FILTER(LANG(?family) = "de") }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "de". }
}`;
  const data = await json(`https://query.wikidata.org/sparql?query=${encodeURIComponent(query)}`, {
    Accept: 'application/sparql-results+json',
  });

  const map = new Map();
  for (const b of data.results.bindings) {
    const qid = b.p.value.split('/').pop();
    if (!map.has(qid)) {
      map.set(qid, { qid, name: b.pLabel.value, nachname: null, parteien: new Set(), bild: null, ende: false, wk: null, geschlecht: null });
    }
    const p = map.get(qid);
    if (b.family) p.nachname = p.nachname || b.family.value;
    if (b.partyLabel && !b.partyEnd) p.parteien.add(b.partyLabel.value);
    if (b.img) p.bild = p.bild || decodeURIComponent(b.img.value.split('/Special:FilePath/').pop());
    if (b.end) p.ende = true;
    if (b.district) p.wk = p.wk || b.district.value;
    if (b.sex) p.geschlecht = p.geschlecht || GESCHLECHT[b.sex.value.split('/').pop()] || 'divers';
  }

  return [...map.values()]
    .filter((p) => !p.ende && !/^Q\d+$/.test(p.name))
    .map((p) => {
      const partei =
        [...p.parteien].map((n) => (PARTEI_KURZ.find(([re]) => re.test(n)) || [])[1]).find(Boolean) || 'Parteilos';
      return {
        qid: p.qid,
        name: p.name,
        nachname: p.nachname || p.name.split(' ').pop(),
        partei,
        fraktion: FRAKTION[partei] || 'Fraktionslos',
        wahlkreis: p.wk ? p.wk.replace(/^Bundestagswahlkreis /, '') : null,
        bild: p.bild,
        geschlecht: p.geschlecht,
      };
    });
}

const strip = (html) => (html || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

async function commons(dateien) {
  const out = new Map();
  for (let i = 0; i < dateien.length; i += 50) {
    const titles = dateien.slice(i, i + 50).map((f) => `File:${f}`).join('|');
    const data = await json(
      'https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo' +
        '&iiprop=url|extmetadata&iiurlwidth=480&iiextmetadatafilter=Artist|LicenseShortName|LicenseUrl' +
        `&titles=${encodeURIComponent(titles)}`,
    );
    const norm = new Map((data.query.normalized || []).map((n) => [n.to, n.from]));
    for (const page of Object.values(data.query.pages)) {
      const info = page.imageinfo && page.imageinfo[0];
      if (!info) continue;
      const original = (norm.get(page.title) || page.title).replace(/^File:/, '').replace(/_/g, ' ');
      const m = info.extmetadata || {};
      out.set(original, {
        photoUrl: (info.thumburl || info.url).split('?')[0],
        photoAuthor: strip(m.Artist && m.Artist.value).slice(0, 120) || 'unbekannt',
        photoLicense: (m.LicenseShortName && m.LicenseShortName.value) || null,
        photoLicenseUrl: (m.LicenseUrl && m.LicenseUrl.value) || null,
        photoSource: info.descriptionurl,
      });
    }
  }
  return out;
}

let running = false;

async function importMembers(strapi) {
  if (running) return null;
  running = true;
  const t0 = Date.now();
  try {
    const personen = await wikidata();
    let fotos = new Map();
    try {
      fotos = await commons([...new Set(personen.map((p) => p.bild).filter(Boolean))]);
    } catch (e) {
      strapi.log.warn(`[members] Commons nicht erreichbar (${e.message}) – Fotos bleiben unverändert.`);
    }

    const docs = strapi.documents(UID);
    const vorhanden = await docs.findMany({ fields: ['wikidataId', 'slug', 'locked', ...IMPORT_FIELDS], limit: 5000 });
    const byQid = new Map(vorhanden.filter((d) => d.wikidataId).map((d) => [d.wikidataId, d]));
    const slugs = new Set(vorhanden.map((d) => d.slug));
    const stats = { neu: 0, aktualisiert: 0, ausgeschieden: 0 };

    for (const p of personen) {
      const foto = p.bild ? fotos.get(p.bild.replace(/_/g, ' ')) : null;
      const data = {
        name: p.name,
        lastName: p.nachname,
        party: p.partei,
        faction: p.fraktion,
        constituency: p.wahlkreis,
        geschlecht: p.geschlecht,
        electoralPeriod: WAHLPERIODE,
        active: true,
        ...(foto || (fotos.size ? { photoUrl: null, photoAuthor: null, photoLicense: null, photoLicenseUrl: null, photoSource: null } : {})),
      };
      const alt = byQid.get(p.qid);
      if (!alt) {
        let slug = slugify(p.name);
        if (slugs.has(slug)) slug = `${slug}-${p.qid.toLowerCase()}`;
        slugs.add(slug);
        await docs.create({ data: { ...data, slug, wikidataId: p.qid } });
        stats.neu++;
      } else if (!alt.locked) {
        const diff = Object.fromEntries(Object.entries(data).filter(([k, v]) => (alt[k] ?? null) !== (v ?? null)));
        if (Object.keys(diff).length) {
          await docs.update({ documentId: alt.documentId, data: diff });
          stats.aktualisiert++;
        }
      }
    }

    const aktiv = new Set(personen.map((p) => p.qid));
    for (const d of vorhanden) {
      if (d.wikidataId && !aktiv.has(d.wikidataId) && d.active && !d.locked) {
        await docs.update({ documentId: d.documentId, data: { active: false } });
        stats.ausgeschieden++;
      }
    }

    strapi.log.info(`[members] Import fertig in ${Math.round((Date.now() - t0) / 1000)} s: ${JSON.stringify(stats)}`);
    return stats;
  } catch (e) {
    strapi.log.error(`[members] Import fehlgeschlagen: ${e.message}`);
    return null;
  } finally {
    running = false;
  }
}

module.exports = { importMembers, slugify };
