'use strict';

// Abgeordnetenbefragung: zu jedem aktiven, sichtbaren Abgeordneten eine eigene Befragung
// (Slug mdb-<slug des Abgeordneten>, 42 Sekunden, Anrede „Sie“). Im Management stehen sie gesondert
// unter „Abgeordnete“; auf der Website öffnet sie der Knopf auf der Seite des Abgeordneten.
//
// Läuft nach dem Start und nach jedem Abgeordneten-Import. Legt fehlende an, passt die automatisch
// erzeugte Frage an (Name/Geschlecht geändert), nimmt Befragungen ausgeschiedener oder verborgener
// Abgeordneter von der Website. Eine im Management von Hand geänderte Frage bleibt unangetastet.

const MEMBER = 'api::member.member';
const SURVEY = 'api::survey.survey';
const VORSATZ = 'mdb-';
const AUTO = /^Was denken Sie über .+\? Sind Sie zufrieden mit (seiner|ihrer|der) Politik( von .+)?\?$/;

function frage(m) {
  const wessen = m.geschlecht === 'weiblich' ? 'ihrer Politik' : m.geschlecht === 'maennlich' ? 'seiner Politik' : `der Politik von ${m.name}`;
  return `Was denken Sie über ${m.name}? Sind Sie zufrieden mit ${wessen}?`;
}

const slugVon = (m) => `${VORSATZ}${m.slug}`.slice(0, 99);

let laeuft = false;

async function abgeordnetenBefragungen(strapi) {
  if (laeuft) return null;
  laeuft = true;
  const t0 = Date.now();
  const stats = { neu: 0, frage: 0, beendet: 0 };
  try {
    const mitglieder = await strapi.documents(MEMBER).findMany({ fields: ['slug', 'name', 'geschlecht', 'active', 'hidden'], limit: 5000 });
    const vorhanden = await strapi.documents(SURVEY).findMany({
      status: 'draft',
      filters: { kategorie: 'abgeordnete' },
      fields: ['slug', 'question', 'title'],
      limit: 5000,
    });
    const live = new Set(
      (await strapi.documents(SURVEY).findMany({ status: 'published', filters: { kategorie: 'abgeordnete' }, fields: ['slug'], limit: 5000 })).map((s) => s.slug),
    );
    const nachSlug = new Map(vorhanden.map((s) => [s.slug, s]));

    for (const m of mitglieder) {
      if (!m.slug || !m.name) continue;
      const slug = slugVon(m);
      const s = nachSlug.get(slug);
      const aktiv = m.active && !m.hidden;
      if (!s) {
        if (!aktiv) continue;
        await strapi.documents(SURVEY).create({
          data: {
            title: `Abgeordnetenbefragung: ${m.name}`,
            slug,
            question: frage(m),
            kategorie: 'abgeordnete',
            abgeordneter: m.documentId,
            address: 'Sie',
            backendPath: 'demokrator',
            recordingSeconds: 42,
            fourtytwo: true,
            isMaster: false,
            testbefragung: false,
          },
          status: 'published',
        });
        stats.neu++;
        continue;
      }
      if (!aktiv) {
        if (live.has(slug)) {
          await strapi.documents(SURVEY).unpublish({ documentId: s.documentId });
          stats.beendet++;
        }
        continue;
      }
      const soll = frage(m);
      if (s.question !== soll && AUTO.test(s.question || '')) {
        await strapi.documents(SURVEY).update({ documentId: s.documentId, data: { question: soll, title: `Abgeordnetenbefragung: ${m.name}` } });
        if (live.has(slug)) await strapi.documents(SURVEY).publish({ documentId: s.documentId });
        stats.frage++;
      }
    }
    if (stats.neu || stats.frage || stats.beendet) {
      strapi.log.info(`[abgeordnete] Befragungen abgeglichen in ${Math.round((Date.now() - t0) / 1000)} s: ${JSON.stringify(stats)}`);
    }
    return stats;
  } catch (e) {
    strapi.log.error(`[abgeordnete] Befragungen nicht abgeglichen: ${e.message}`);
    return null;
  } finally {
    laeuft = false;
  }
}

// Nach Änderungen an Abgeordneten (Import, Ausblenden im Admin) einmal gesammelt abgleichen
let timer = null;
function planen(strapi, ms = 10000) {
  clearTimeout(timer);
  timer = setTimeout(() => abgeordnetenBefragungen(strapi), ms);
}

function middleware(strapi) {
  return async (ctx, next) => {
    const ergebnis = await next();
    if (ctx.uid === MEMBER && ['create', 'update', 'delete'].includes(ctx.action)) planen(strapi);
    return ergebnis;
  };
}

/**
 * Beim Start: Fehlt den Abgeordneten noch das Geschlecht (vor dem Import mit P21), erst einmal importieren,
 * damit die Fragen gleich „seiner“/„ihrer“ Politik lauten; dann abgleichen.
 */
async function beimStart(strapi) {
  const { importMembers } = require('./members-import');
  const store = strapi.store({ type: 'plugin', name: 'demokrator' });
  const ohne = await strapi.documents(MEMBER).count({ filters: { active: true, geschlecht: { $null: true } } });
  if (ohne && !(await store.get({ key: 'fill:geschlecht' }))) {
    await importMembers(strapi);
    await store.set({ key: 'fill:geschlecht', value: true });
  }
  clearTimeout(timer);
  return abgeordnetenBefragungen(strapi);
}

module.exports = { abgeordnetenBefragungen, beimStart, middleware, frage, slugVon };
