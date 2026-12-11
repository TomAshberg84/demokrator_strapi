'use strict';

const { voices, surveys, articles } = require('../data/seed.json');
const { importMembers } = require('./lib/members-import');

const PUBLIC_READ = ['voice', 'survey', 'municipality', 'article', 'member'];

async function setPublicReadPermissions() {
  const role = await strapi
    .query('plugin::users-permissions.role')
    .findOne({ where: { type: 'public' } });
  if (!role) return;

  for (const api of PUBLIC_READ) {
    for (const action of ['find', 'findOne']) {
      const name = `api::${api}.${api}.${action}`;
      const exists = await strapi
        .query('plugin::users-permissions.permission')
        .findOne({ where: { action: name, role: role.id } });
      if (!exists) {
        await strapi
          .query('plugin::users-permissions.permission')
          .create({ data: { action: name, role: role.id } });
      }
    }
  }
}

/**
 * Legt die Startinhalte genau einmal an (Merker im Strapi-Store), auch wenn
 * schon andere Einträge existieren – z. B. Reste der Strapi-Vorlage.
 * Einträge mit gleichem Schlüssel werden übersprungen.
 */
async function seedOnce(uid, entries, keyOf) {
  const store = strapi.store({ type: 'plugin', name: 'demokrator' });
  const flag = `seeded:${uid}`;
  if (await store.get({ key: flag })) return 0;

  let created = 0;
  for (const data of entries) {
    const exists = await strapi.documents(uid).findFirst({ filters: keyOf(data), status: 'draft' });
    if (exists) continue;
    await strapi.documents(uid).create({ data, status: 'published' });
    created++;
  }
  await store.set({ key: flag, value: new Date().toISOString() });
  return created;
}

/**
 * Einmalige Korrektur: Die Masterfrage wurde mit dem Pfad 'politik-zufriedenheit' angelegt,
 * den das Befragungs-Backend nicht kennt (500 – die Befragung startete nicht). Bekannt ist
 * 'demokrator'. Läuft nur einmal, damit ein später bewusst gesetzter Pfad bleibt.
 */
async function backendPfadKorrigieren() {
  const store = strapi.store({ type: 'plugin', name: 'demokrator' });
  const flag = 'fix:backendPath-demokrator';
  if (await store.get({ key: flag })) return;
  const { count } = await strapi.db
    .query('api::survey.survey')
    .updateMany({ where: { backendPath: 'politik-zufriedenheit' }, data: { backendPath: 'demokrator' } });
  if (count) strapi.log.info(`Befragung: backendPath bei ${count} Einträgen auf 'demokrator' korrigiert`);
  await store.set({ key: flag, value: true });
}

/** Einmalig: Bestehende Konten, die aus einer Befragung kamen (source = Slug), bekommen die Teilnahme vermerkt. */
async function teilnahmenNachtragen() {
  const store = strapi.store({ type: 'plugin', name: 'demokrator' });
  const flag = 'fix:teilnahmen-aus-source';
  if (await store.get({ key: flag })) return;
  const slugs = new Set((await strapi.db.query('api::survey.survey').findMany({ select: ['slug'] })).map((x) => x.slug));
  const konten = await strapi.db.query('api::account.account').findMany({ select: ['id', 'source', 'befragungen'] });
  let n = 0;
  for (const k of konten) {
    const l = Array.isArray(k.befragungen) ? k.befragungen : [];
    if (k.source && slugs.has(k.source) && !l.includes(k.source)) {
      await strapi.db.query('api::account.account').update({ where: { id: k.id }, data: { befragungen: [...l, k.source] } });
      n++;
    }
  }
  if (n) strapi.log.info(`Konten: Teilnahme bei ${n} Konten nachgetragen`);
  await store.set({ key: flag, value: true });
}

/**
 * Super-Admin für management.demokrator.org aus MANAGEMENT_ADMIN_EMAIL: wird angelegt und bekommt eine
 * Einladung (Link zum Festlegen von Passwort und Zwei-Faktor). Abgelaufene Einladungen werden neu verschickt.
 */
async function superAdmin() {
  const email = String(process.env.MANAGEMENT_ADMIN_EMAIL || '').trim().toLowerCase();
  if (!email) return;
  const crypto = require('node:crypto');
  const mails = require('./api/account/mails');
  const UID = 'api::management.management-user';
  const db = strapi.db.query(UID);
  let u = await db.findOne({ where: { email } });
  if (u && (u.status !== 'eingeladen' || (u.einladungBis && new Date(u.einladungBis) > new Date()))) return;
  const TAGE = 7;
  const roh = crypto.randomBytes(32).toString('hex');
  const daten = {
    einladungHash: crypto.createHash('sha256').update(roh).digest('hex'),
    einladungBis: new Date(Date.now() + TAGE * 86400000),
  };
  if (u) u = await db.update({ where: { id: u.id }, data: daten });
  else u = await strapi.documents(UID).create({ data: { email, rolle: 'superadmin', status: 'eingeladen', ...daten } });
  const basis = (process.env.MANAGEMENT_URL || 'https://management.demokrator.org/management').replace(/\/$/, '');
  const link = `${basis}/#/einrichten?t=${roh}`;
  const site = (process.env.SITE_URL || 'https://www.demokrator.org').replace(/\/$/, '');
  if (process.env.ACCOUNT_LOG_CODES === 'true' && !process.env.SMTP_HOST) {
    strapi.log.info(`[management] Einladung für ${email}: ${link}`);
    return;
  }
  try {
    await strapi.plugin('email').service('email').send({ to: email, ...mails.einladungMail({ link, rolle: 'superadmin', tage: TAGE, site }) });
    strapi.log.info(`[management] Einladung an ${email} verschickt`);
  } catch (e) {
    strapi.log.error(`[management] Einladung an ${email} fehlgeschlagen: ${e.message}`);
  }
}

module.exports = async () => {
  await setPublicReadPermissions();
  await backendPfadKorrigieren();
  await teilnahmenNachtragen();
  await superAdmin();

  const created = {
    voices: await seedOnce('api::voice.voice', voices, (v) => ({ time: v.time, quote: v.quote })),
    surveys: await seedOnce('api::survey.survey', surveys, (s) => ({ slug: s.slug })),
    articles: await seedOnce('api::article.article', articles, (a) => ({ slug: a.slug })),
  };
  if (Object.values(created).some(Boolean)) {
    strapi.log.info(`Startinhalte angelegt: ${JSON.stringify(created)}`);
  }

  // Abgeordnete beim ersten Start einmal importieren (im Hintergrund, blockiert den Start nicht)
  const members = await strapi.documents('api::member.member').count();
  if (!members) setTimeout(() => importMembers(strapi), 5000);
};
