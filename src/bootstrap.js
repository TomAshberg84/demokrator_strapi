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

module.exports = async () => {
  await setPublicReadPermissions();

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
