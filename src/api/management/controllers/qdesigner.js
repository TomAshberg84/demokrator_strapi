'use strict';

// QDesigner im Management: Befragungen anlegen, ändern und beenden (nur Super-Admins).
//
// Eine Befragung aus dem QDesigner wird sofort veröffentlicht. Danach übernehmen die bestehenden
// Document-Middlewares: fourtytwo-Abgleich (Kamata) und Neubau der Website.
// Vorgaben für alles, was der Wizard nicht abfragt: Anrede „Sie“, .NET-Pfad „demokrator“. Sprechzeit: 42, 60 oder 100 s.

const { benutzer } = require('./management');
const fourtytwo = require('../../../lib/fourtytwo');
const { befragungsKennzahlen } = require('../../../lib/auswertung');

const UID = 'api::survey.survey';
const NICHT = 'Sie sind nicht authentifiziert.';

const FELDER = ['title', 'slug', 'question', 'description', 'startsAt', 'endsAt', 'maxAnswers', 'testbefragung', 'isMaster', 'fourtytwo', 'recordingSeconds', 'kategorie', 'createdAt', 'updatedAt'];

async function superadmin(ctx) {
  const u = await benutzer(ctx);
  if (!u) {
    ctx.unauthorized(NICHT);
    return null;
  }
  if (u.rolle !== 'superadmin') {
    ctx.forbidden('Nur für Super-Admins');
    return null;
  }
  return u;
}

const text = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');

function zeit(v) {
  if (v === null || v === undefined || v === '') return null;
  const t = new Date(String(v));
  return Number.isNaN(t.getTime()) ? undefined : t.toISOString();
}

/** Eingaben prüfen → { daten } oder { fehler } */
function pruefen(b) {
  const title = text(b.title);
  const question = String(b.question ?? '').trim();
  const description = String(b.description ?? '').trim();
  if (title.length < 3 || title.length > 120) return { fehler: 'Der Name braucht 3 bis 120 Zeichen.' };
  if (question.length < 10 || question.length > 1000) return { fehler: 'Die Frage braucht 10 bis 1000 Zeichen.' };
  if (description.length > 600) return { fehler: 'Die Beschreibung darf höchstens 600 Zeichen haben.' };

  const startsAt = zeit(b.startsAt);
  const endsAt = zeit(b.endsAt);
  if (startsAt === undefined || endsAt === undefined) return { fehler: 'Der Zeitraum ist ungültig.' };
  if (startsAt && endsAt && endsAt <= startsAt) return { fehler: 'Das Ende muss nach dem Beginn liegen.' };

  let maxAnswers = null;
  if (b.maxAnswers !== null && b.maxAnswers !== undefined && b.maxAnswers !== '') {
    maxAnswers = Number(b.maxAnswers);
    if (!Number.isInteger(maxAnswers) || maxAnswers < 1 || maxAnswers > 10000000) return { fehler: 'Das Limit muss eine ganze Zahl ab 1 sein.' };
  }
  const recordingSeconds = b.recordingSeconds === undefined || b.recordingSeconds === null ? 42 : Number(b.recordingSeconds);
  if (![42, 60, 100].includes(recordingSeconds)) return { fehler: 'Die Sprechzeit muss 42, 60 oder 100 Sekunden sein.' };
  return {
    daten: { recordingSeconds, title, question, description: description || null, startsAt, endsAt, maxAnswers, testbefragung: b.testbefragung === true, isMaster: b.isMaster === true && b.testbefragung !== true },
  };
}

function slugVon(titel) {
  const s = titel
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  return s.length >= 2 ? s : `befragung-${Date.now().toString(36)}`;
}

async function freierSlug(titel) {
  const basis = slugVon(titel);
  for (let i = 1; i < 100; i++) {
    const slug = i === 1 ? basis : `${basis}-${i}`;
    const da = await strapi.db.query(UID).findOne({ where: { slug }, select: ['id'] });
    if (!da) return slug;
  }
  return `${basis}-${Date.now().toString(36)}`;
}

/** → { befragungen, anzahlenFolgen }: anzahlenFolgen = Kamata hat (noch) nicht geantwortet, Zahlen kommen beim nächsten Laden */
async function liste() {
  const [entwuerfe, veroeffentlicht, { werte: anzahl, frisch }, kennzahlen] = await Promise.all([
    strapi.documents(UID).findMany({
      status: 'draft',
      fields: FELDER,
      populate: { abgeordneter: { fields: ['name', 'slug', 'party', 'faction', 'active', 'hidden'] } },
      sort: 'createdAt:desc',
      limit: 5000,
    }),
    strapi.documents(UID).findMany({ status: 'published', fields: ['slug'], limit: 5000 }),
    fourtytwo.anzahlen(),
    befragungsKennzahlen(),
  ]);
  const live = new Set(veroeffentlicht.map((s) => s.documentId));
  const befragungen = entwuerfe.map((s) => ({
    id: s.documentId,
    ...Object.fromEntries(FELDER.map((k) => [k, s[k] ?? null])),
    kategorie: s.kategorie || 'allgemein',
    abgeordneter: s.abgeordneter
      ? { name: s.abgeordneter.name, slug: s.abgeordneter.slug, partei: s.abgeordneter.party || null, fraktion: s.abgeordneter.faction || null }
      : null,
    veroeffentlicht: live.has(s.documentId),
    antworten: anzahl[s.slug] ?? null,
    // Besuche, geöffnete Fenster, abgeschickte Antworten und Quote aus der Besucherstatistik
    kennzahlen: kennzahlen[s.slug] ?? null,
  }));
  return { befragungen, anzahlenFolgen: !frisch };
}

module.exports = {
  async liste(ctx) {
    if (!(await superadmin(ctx))) return;
    ctx.body = await liste();
  },

  async anlegen(ctx) {
    if (!(await superadmin(ctx))) return;
    const { daten, fehler } = pruefen(ctx.request.body || {});
    if (fehler) return ctx.badRequest(fehler);
    const doc = await strapi.documents(UID).create({
      data: { ...daten, slug: await freierSlug(daten.title), address: 'Sie', backendPath: 'demokrator', fourtytwo: true },
      status: 'published',
    });
    ctx.status = 201;
    ctx.body = { befragung: (await liste()).befragungen.find((s) => s.id === doc.documentId) };
  },

  async aendern(ctx) {
    if (!(await superadmin(ctx))) return;
    const id = String(ctx.params.id || '');
    const da = await strapi.documents(UID).findOne({ documentId: id, status: 'draft', fields: ['slug'] });
    if (!da) return ctx.notFound('Befragung nicht gefunden');
    const { daten, fehler } = pruefen(ctx.request.body || {});
    if (fehler) return ctx.badRequest(fehler);
    await strapi.documents(UID).update({ documentId: id, data: daten });
    await strapi.documents(UID).publish({ documentId: id });
    ctx.body = { befragung: (await liste()).befragungen.find((s) => s.id === id) };
  },

  /** Kennzahlen aus fourtytwo; ohne Antworten bzw. ohne Verbindung: leer mit Hinweis. */
  async auswertung(ctx) {
    if (!(await superadmin(ctx))) return;
    const id = String(ctx.params.id || '');
    const da = await strapi.documents(UID).findOne({ documentId: id, status: 'draft', fields: ['slug'] });
    if (!da) return ctx.notFound('Befragung nicht gefunden');
    try {
      ctx.body = { auswertung: await fourtytwo.auswertung(da.slug) };
    } catch (e) {
      // 404: in fourtytwo (noch) nicht angelegt – z. B. direkt nach dem Anlegen, vor dem Abgleich
      ctx.body = { auswertung: null, hinweis: /: 404 /.test(e.message) ? 'noch_nicht_abgeglichen' : 'nicht_erreichbar' };
    }
  },

  /** QAnalyzer: Versionen des Vektorraums (ohne Inhalt) bzw. neue Version rechnen / Inhalt / löschen. */
  async vektorraum(ctx) {
    if (!(await superadmin(ctx))) return;
    const da = await strapi.documents(UID).findOne({ documentId: String(ctx.params.id || ''), status: 'draft', fields: ['slug'] });
    if (!da) return ctx.notFound('Befragung nicht gefunden');
    if (!fourtytwo.analyseBereit()) {
      ctx.body = { eingerichtet: false };
      return;
    }
    const raum = ctx.params.raum ? String(ctx.params.raum) : null;
    if (raum && !/^[0-9a-f]{32}$/.test(raum)) return ctx.notFound('Version nicht gefunden');
    try {
      const m = ctx.request.method;
      const r =
        m === 'POST' ? await fourtytwo.vektorraum.rechnen(da.slug)
        : m === 'DELETE' ? await fourtytwo.vektorraum.loeschen(da.slug, raum)
        : raum ? await fourtytwo.vektorraum.inhalt(da.slug, raum)
        : await fourtytwo.vektorraum.liste(da.slug);
      ctx.body = { eingerichtet: true, ...r };
    } catch (e) {
      if (e instanceof fourtytwo.KamataFehler && e.status < 500) {
        ctx.status = e.status === 404 ? 404 : e.status === 422 ? 422 : 409;
        ctx.body = { fehler: e.detail };
        return;
      }
      strapi.log.warn(`QAnalyzer: ${e.message}`);
      ctx.status = 502;
      ctx.body = { fehler: 'nicht_erreichbar' };
    }
  },

  /** Entweder-oder: eine Auswahl von Aussagen eines Vektorraums zwei Positionen zuordnen (Proxy zu Kamata). */
  async gegenueberstellung(ctx) {
    if (!(await superadmin(ctx))) return;
    const da = await strapi.documents(UID).findOne({ documentId: String(ctx.params.id || ''), status: 'draft', fields: ['slug'] });
    if (!da) return ctx.notFound('Befragung nicht gefunden');
    if (!fourtytwo.analyseBereit()) {
      ctx.body = { eingerichtet: false };
      return;
    }
    const raum = String(ctx.params.raum || '');
    const gg = ctx.params.gg ? String(ctx.params.gg) : null;
    if (!/^[0-9a-f]{32}$/.test(raum) || (gg && !/^[0-9a-f]{32}$/.test(gg))) return ctx.notFound('Nicht gefunden');
    try {
      const m = ctx.request.method;
      let r;
      if (m === 'POST') {
        const b = ctx.request.body || {};
        const text = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
        const nrs = Array.isArray(b.nrs) ? b.nrs.filter((n) => Number.isInteger(n) && n >= 0).slice(0, 2000) : [];
        const daten = { pol_a: text(b.pol_a, 200), pol_b: text(b.pol_b, 200), nrs, titel: text(b.titel, 200) || null, auswahl: text(b.auswahl, 200) || null };
        if (daten.pol_a.length < 2 || daten.pol_b.length < 2 || !nrs.length) {
          ctx.status = 422;
          ctx.body = { fehler: 'eingabe_unvollstaendig' };
          return;
        }
        r = await fourtytwo.vektorraum.ggStarten(da.slug, raum, daten);
      } else if (m === 'DELETE') r = await fourtytwo.vektorraum.ggLoeschen(da.slug, raum, gg);
      else r = gg ? await fourtytwo.vektorraum.gg(da.slug, raum, gg) : await fourtytwo.vektorraum.ggListe(da.slug, raum);
      ctx.body = { eingerichtet: true, ...r };
    } catch (e) {
      if (e instanceof fourtytwo.KamataFehler && e.status < 500) {
        ctx.status = e.status === 404 ? 404 : e.status === 422 ? 422 : 409;
        ctx.body = { fehler: e.detail };
        return;
      }
      strapi.log.warn(`QAnalyzer: ${e.message}`);
      ctx.status = 502;
      ctx.body = { fehler: 'nicht_erreichbar' };
    }
  },

  /** Gespräch mit den Daten einer Befragung (QAnalyzer): Verlauf, Frage zu einer Auswahl, Verlauf leeren (Proxy zu Kamata). */
  async gespraech(ctx) {
    if (!(await superadmin(ctx))) return;
    const da = await strapi.documents(UID).findOne({ documentId: String(ctx.params.id || ''), status: 'draft', fields: ['slug'] });
    if (!da) return ctx.notFound('Befragung nicht gefunden');
    if (!fourtytwo.analyseBereit()) {
      ctx.body = { eingerichtet: false };
      return;
    }
    try {
      const m = ctx.request.method;
      let r;
      if (m === 'POST') {
        const b = ctx.request.body || {};
        const frage = typeof b.frage === 'string' ? b.frage.trim().slice(0, 1000) : '';
        const raum = typeof b.raum === 'string' && /^[0-9a-f]{32}$/.test(b.raum) ? b.raum : null;
        const nrs = Array.isArray(b.nrs) ? b.nrs.filter((n) => Number.isInteger(n) && n >= 0).slice(0, 50000) : [];
        if (frage.length < 2 || !raum || !nrs.length) {
          ctx.status = 422;
          ctx.body = { fehler: 'eingabe_unvollstaendig' };
          return;
        }
        const auswahl = typeof b.auswahl === 'string' ? b.auswahl.trim().slice(0, 200) || null : null;
        r = await fourtytwo.vektorraum.fragen(da.slug, { frage, raum, nrs, auswahl });
      } else if (m === 'DELETE') r = await fourtytwo.vektorraum.leeren(da.slug);
      else r = await fourtytwo.vektorraum.gespraech(da.slug);
      ctx.body = { eingerichtet: true, ...r };
    } catch (e) {
      if (e instanceof fourtytwo.KamataFehler && e.status < 500) {
        ctx.status = e.status === 404 ? 404 : e.status === 422 ? 422 : 409;
        ctx.body = { fehler: e.detail };
        return;
      }
      strapi.log.warn(`QAnalyzer: ${e.message}`);
      ctx.status = 502;
      ctx.body = { fehler: 'nicht_erreichbar' };
    }
  },

  /** Sofort beenden: Ende auf jetzt setzen (die Antworten bleiben, die Befragung bleibt sichtbar als beendet). */
  async beenden(ctx) {
    if (!(await superadmin(ctx))) return;
    const id = String(ctx.params.id || '');
    const da = await strapi.documents(UID).findOne({ documentId: id, status: 'draft', fields: ['startsAt'] });
    if (!da) return ctx.notFound('Befragung nicht gefunden');
    const jetzt = new Date();
    const startsAt = da.startsAt && new Date(da.startsAt) > jetzt ? jetzt.toISOString() : da.startsAt;
    await strapi.documents(UID).update({ documentId: id, data: { endsAt: jetzt.toISOString(), startsAt } });
    await strapi.documents(UID).publish({ documentId: id });
    ctx.body = { befragung: (await liste()).befragungen.find((s) => s.id === id) };
  },
};
