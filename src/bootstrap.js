'use strict';

const { voices, surveys, articles } = require('../data/seed.json');

const PUBLIC_READ = ['voice', 'survey', 'municipality', 'article'];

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

async function seedIfEmpty(uid, entries) {
  const count = await strapi.documents(uid).count({ status: 'draft' });
  if (count > 0) return 0;
  for (const data of entries) {
    await strapi.documents(uid).create({ data, status: 'published' });
  }
  return entries.length;
}

module.exports = async () => {
  await setPublicReadPermissions();

  const created = {
    voices: await seedIfEmpty('api::voice.voice', voices),
    surveys: await seedIfEmpty('api::survey.survey', surveys),
    articles: await seedIfEmpty('api::article.article', articles),
  };
  if (Object.values(created).some(Boolean)) {
    strapi.log.info(`Startinhalte angelegt: ${JSON.stringify(created)}`);
  }
};
