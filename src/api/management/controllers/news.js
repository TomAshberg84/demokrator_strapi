'use strict';

// News im Management: Beiträge als Markdown schreiben, als Entwurf speichern, veröffentlichen,
// zurückziehen (nur Super-Admins).
//
// Strapi führt pro Beitrag einen Entwurf und – nach dem Veröffentlichen – eine veröffentlichte Fassung.
// Gespeichert wird immer in den Entwurf; erst „Veröffentlichen“ macht ihn öffentlich (und löst über die
// Document-Middleware den Neubau der Website aus).
//
// Wer verfasst, geändert und veröffentlicht hat, steht in den internen Feldern verfasstVon,
// zuletztGeaendertVon, veroeffentlichtVon und im Verlauf (private: nicht über die öffentliche API).

const { benutzer } = require('./management');

const UID = 'api::article.article';
const NICHT = 'Sie sind nicht authentifiziert.';
const KATEGORIEN = ['Bericht', 'Ergebnisse', 'Aus den Kommunen', 'Veranstaltung', 'Presse'];
const MAX_MARKDOWN = 100000;
const MAX_VERLAUF = 200;
const MAX_BILD = 10 * 1024 * 1024;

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

/** Eintrag für den Verlauf: wer (E-Mail und Name) hat wann was getan */
const schritt = (u, aktion) => ({ aktion, wer: u.email, name: u.name || null, wann: new Date().toISOString() });
const mitSchritt = (verlauf, eintrag) => [...(Array.isArray(verlauf) ? verlauf : []), eintrag].slice(-MAX_VERLAUF);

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
    .slice(0, 70)
    .replace(/-+$/, '');
  return s.length >= 2 ? s : `news-${Date.now().toString(36)}`;
}

async function freierSlug(titel, ausser) {
  const basis = slugVon(titel);
  for (let i = 1; i < 100; i++) {
    const slug = i === 1 ? basis : `${basis}-${i}`;
    const da = await strapi.db.query(UID).findOne({ where: { slug }, select: ['documentId'] });
    if (!da || da.documentId === ausser) return slug;
  }
  return `${basis}-${Date.now().toString(36)}`;
}

/** Eingaben prüfen → { daten } oder { fehler }. veroeffentlichen: strengere Pflichtfelder. */
function pruefen(b, veroeffentlichen) {
  const title = text(b.title);
  const excerpt = String(b.excerpt ?? '').trim();
  const markdown = String(b.markdown ?? '').replace(/\r\n/g, '\n');
  const author = text(b.author);
  if (title.length < 3 || title.length > 160) return { fehler: 'Der Titel braucht 3 bis 160 Zeichen.' };
  if (excerpt.length > 280) return { fehler: 'Der Kurztext darf höchstens 280 Zeichen haben.' };
  if (markdown.length > MAX_MARKDOWN) return { fehler: 'Der Text ist zu lang.' };
  if (author.length > 80) return { fehler: 'Der Name unter dem Beitrag darf höchstens 80 Zeichen haben.' };
  const category = KATEGORIEN.includes(b.category) ? b.category : 'Bericht';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(b.date || '')) ? b.date : null;
  if (b.date && !date) return { fehler: 'Das Datum ist ungültig.' };
  let cover = null;
  if (b.cover !== null && b.cover !== undefined && b.cover !== '') {
    cover = Number(b.cover);
    if (!Number.isInteger(cover) || cover < 1) return { fehler: 'Das Titelbild ist ungültig.' };
  }
  if (veroeffentlichen) {
    if (!excerpt) return { fehler: 'Zum Veröffentlichen fehlt der Kurztext.' };
    if (!date) return { fehler: 'Zum Veröffentlichen fehlt das Datum.' };
    if (!markdown.trim()) return { fehler: 'Zum Veröffentlichen fehlt der Text.' };
  }
  return { daten: { title, excerpt, markdown, author: author || null, category, date, featured: b.featured === true, cover } };
}

// ---------- Ältere Artikel (Strapi-„Blocks“) in Markdown umwandeln ----------

function inlineMd(n) {
  if (!n) return '';
  if (n.type === 'link') return `[${(n.children || []).map(inlineMd).join('')}](${n.url || ''})`;
  let t = n.text ?? (n.children || []).map(inlineMd).join('');
  if (!t) return '';
  if (n.code) t = `\`${t}\``;
  if (n.bold) t = `**${t}**`;
  if (n.italic) t = `*${t}*`;
  if (n.strikethrough) t = `~~${t}~~`;
  return t;
}

function blocksZuMarkdown(blocks) {
  if (!Array.isArray(blocks)) return '';
  const kinder = (b) => (b.children || []).map(inlineMd).join('');
  return blocks
    .map((b) => {
      switch (b.type) {
        case 'heading':
          return `${'#'.repeat(Math.min(Math.max(b.level || 2, 2), 4))} ${kinder(b)}`;
        case 'list':
          return (b.children || []).map((li, i) => `${b.format === 'ordered' ? `${i + 1}.` : '-'} ${kinder(li)}`).join('\n');
        case 'quote':
          return `> ${kinder(b)}`;
        case 'code':
          return `\`\`\`\n${(b.children || []).map((c) => c.text || '').join('')}\n\`\`\``;
        case 'image':
          return b.image?.url ? `![${b.image.alternativeText || ''}](${b.image.url})` : '';
        default:
          return kinder(b);
      }
    })
    .filter((s) => s.trim())
    .join('\n\n');
}

// ---------- Stand eines Beitrags ----------

/** entwurf: nie veröffentlicht · veroeffentlicht · geaendert: veröffentlicht, Entwurf hat neuere Änderungen */
function standVon(entwurf, live) {
  if (!live) return 'entwurf';
  // Beim Veröffentlichen übernimmt die veröffentlichte Fassung den Zeitstempel des Entwurfs
  return new Date(entwurf.updatedAt) > new Date(live.updatedAt) ? 'geaendert' : 'veroeffentlicht';
}

const bild = (c) => (c ? { id: c.id, url: c.url, alt: c.alternativeText || null } : null);

function kurz(e, live) {
  return {
    id: e.documentId,
    title: e.title,
    slug: e.slug,
    excerpt: e.excerpt,
    category: e.category,
    date: e.date,
    featured: !!e.featured,
    stand: standVon(e, live),
    verfasstVon: e.verfasstVon || null,
    zuletztGeaendertVon: e.zuletztGeaendertVon || null,
    veroeffentlichtVon: live?.veroeffentlichtVon || e.veroeffentlichtVon || null,
    veroeffentlichtAm: live?.publishedAt || null,
    geaendertAm: e.updatedAt,
    angelegtAm: e.createdAt,
    cover: bild(e.cover),
  };
}

async function laden(documentId) {
  const [entwurf, live] = await Promise.all([
    strapi.documents(UID).findOne({ documentId, status: 'draft', populate: ['cover'] }),
    strapi.documents(UID).findOne({ documentId, status: 'published' }),
  ]);
  return { entwurf, live };
}

function voll(entwurf, live) {
  const markdown = entwurf.markdown || blocksZuMarkdown(entwurf.content);
  return { ...kurz(entwurf, live), markdown, author: entwurf.author || null, verlauf: Array.isArray(entwurf.verlauf) ? entwurf.verlauf : [] };
}

module.exports = {
  async liste(ctx) {
    if (!(await superadmin(ctx))) return;
    const [entwuerfe, live] = await Promise.all([
      strapi.documents(UID).findMany({ status: 'draft', populate: ['cover'], sort: 'updatedAt:desc', limit: 500 }),
      strapi.documents(UID).findMany({ status: 'published', fields: ['documentId', 'updatedAt', 'publishedAt', 'veroeffentlichtVon'], limit: 500 }),
    ]);
    const nachId = new Map(live.map((l) => [l.documentId, l]));
    ctx.body = { beitraege: entwuerfe.map((e) => kurz(e, nachId.get(e.documentId))) };
  },

  async lesen(ctx) {
    if (!(await superadmin(ctx))) return;
    const { entwurf, live } = await laden(ctx.params.id);
    if (!entwurf) return ctx.notFound('Beitrag nicht gefunden');
    ctx.body = { beitrag: voll(entwurf, live) };
  },

  async anlegen(ctx) {
    const u = await superadmin(ctx);
    if (!u) return;
    const { daten, fehler } = pruefen(ctx.request.body || {}, false);
    if (fehler) return ctx.badRequest(fehler);
    const neu = await strapi.documents(UID).create({
      data: {
        ...daten,
        date: daten.date || new Date().toISOString().slice(0, 10),
        slug: await freierSlug(daten.title),
        verfasstVon: u.email,
        zuletztGeaendertVon: u.email,
        verlauf: [schritt(u, 'angelegt')],
      },
    });
    const { entwurf, live } = await laden(neu.documentId);
    ctx.body = { beitrag: voll(entwurf, live) };
  },

  async aendern(ctx) {
    const u = await superadmin(ctx);
    if (!u) return;
    const alt = await strapi.documents(UID).findOne({ documentId: ctx.params.id, status: 'draft' });
    if (!alt) return ctx.notFound('Beitrag nicht gefunden');
    const { daten, fehler } = pruefen(ctx.request.body || {}, false);
    if (fehler) return ctx.badRequest(fehler);
    const warLive = !!(await strapi.documents(UID).findOne({ documentId: alt.documentId, status: 'published' }));
    await strapi.documents(UID).update({
      documentId: alt.documentId,
      data: {
        ...daten,
        date: daten.date || alt.date,
        // Adresse bleibt nach dem ersten Veröffentlichen stabil (Links!); vorher folgt sie dem Titel
        ...(warLive ? {} : { slug: await freierSlug(daten.title, alt.documentId) }),
        zuletztGeaendertVon: u.email,
        verlauf: mitSchritt(alt.verlauf, schritt(u, 'geaendert')),
      },
    });
    const { entwurf, live } = await laden(alt.documentId);
    ctx.body = { beitrag: voll(entwurf, live) };
  },

  /** Speichert die mitgeschickten Felder in den Entwurf und veröffentlicht ihn */
  async veroeffentlichen(ctx) {
    const u = await superadmin(ctx);
    if (!u) return;
    const alt = await strapi.documents(UID).findOne({ documentId: ctx.params.id, status: 'draft' });
    if (!alt) return ctx.notFound('Beitrag nicht gefunden');
    const { daten, fehler } = pruefen(ctx.request.body || {}, true);
    if (fehler) return ctx.badRequest(fehler);
    const warLive = !!(await strapi.documents(UID).findOne({ documentId: alt.documentId, status: 'published' }));
    await strapi.documents(UID).update({
      documentId: alt.documentId,
      data: {
        ...daten,
        ...(warLive ? {} : { slug: await freierSlug(daten.title, alt.documentId) }),
        zuletztGeaendertVon: u.email,
        veroeffentlichtVon: u.email,
        verlauf: mitSchritt(alt.verlauf, schritt(u, warLive ? 'aktualisiert' : 'veroeffentlicht')),
      },
    });
    await strapi.documents(UID).publish({ documentId: alt.documentId });
    const { entwurf, live } = await laden(alt.documentId);
    ctx.body = { beitrag: voll(entwurf, live) };
  },

  /** Nimmt den Beitrag von der Website; der Entwurf bleibt erhalten */
  async zurueckziehen(ctx) {
    const u = await superadmin(ctx);
    if (!u) return;
    const alt = await strapi.documents(UID).findOne({ documentId: ctx.params.id, status: 'draft' });
    if (!alt) return ctx.notFound('Beitrag nicht gefunden');
    await strapi.documents(UID).update({ documentId: alt.documentId, data: { verlauf: mitSchritt(alt.verlauf, schritt(u, 'zurueckgezogen')) } });
    await strapi.documents(UID).unpublish({ documentId: alt.documentId });
    const { entwurf, live } = await laden(alt.documentId);
    ctx.body = { beitrag: voll(entwurf, live) };
  },

  async loeschen(ctx) {
    const u = await superadmin(ctx);
    if (!u) return;
    const alt = await strapi.documents(UID).findOne({ documentId: ctx.params.id, status: 'draft' });
    if (!alt) return ctx.notFound('Beitrag nicht gefunden');
    await strapi.documents(UID).delete({ documentId: alt.documentId });
    strapi.log.info(`[news] „${alt.title}“ gelöscht von ${u.email}`);
    ctx.body = { ok: true };
  },

  /** Bild hochladen (Titelbild oder Bild im Text) → { id, url } */
  async bild(ctx) {
    const u = await superadmin(ctx);
    if (!u) return;
    let datei = ctx.request.files?.datei;
    if (Array.isArray(datei)) datei = datei[0];
    if (!datei) return ctx.badRequest('Keine Datei');
    const typ = datei.mimetype || datei.type || '';
    if (!/^image\/(jpeg|png|webp|gif|avif)$/.test(typ)) return ctx.badRequest('Nur Bilder (JPG, PNG, WebP, GIF, AVIF)');
    if ((datei.size || 0) > MAX_BILD) return ctx.badRequest('Das Bild darf höchstens 10 MB groß sein.');
    const alt = text(ctx.request.body?.alt).slice(0, 200);
    const [hoch] = await strapi
      .plugin('upload')
      .service('upload')
      .upload({ data: { fileInfo: { alternativeText: alt || null } }, files: datei });
    strapi.log.info(`[news] Bild ${hoch.id} hochgeladen von ${u.email}`);
    ctx.body = { id: hoch.id, url: hoch.url, alt: hoch.alternativeText || null };
  },

  // für Tests
  _blocksZuMarkdown: blocksZuMarkdown,
};
