'use strict';

const { importMembers } = require('../src/lib/members-import');

module.exports = {
  // Abgeordnete täglich um 4:30 aus Wikidata/Commons aktualisieren
  importMembers: {
    task: ({ strapi }) => importMembers(strapi),
    options: { rule: '30 4 * * *', tz: 'Europe/Berlin' },
  },
  // Unbestätigte E-Mail-Adressen (nur eingetragen, nie bestätigt) nach 30 Tagen löschen
  unbestaetigteLoeschen: {
    task: async ({ strapi }) => {
      const grenze = new Date(Date.now() - 30 * 24 * 3600 * 1000);
      const r = await strapi.db.query('api::account.account').deleteMany({
        where: { status: 'pending', createdAt: { $lt: grenze } },
      });
      if (r?.count) strapi.log.info(`[konto] ${r.count} unbestätigte Adressen gelöscht`);
    },
    options: { rule: '15 3 * * *', tz: 'Europe/Berlin' },
  },
  // Besucherstatistik: Einträge nach 400 Tagen löschen
  besucheLoeschen: {
    task: async ({ strapi }) => {
      const { tagVon } = require('../src/lib/statistik');
      const grenze = tagVon(Date.now() - 400 * 86400000);
      const r = await strapi.db.query('api::besuch.besuch').deleteMany({ where: { tag: { $lt: grenze } } });
      if (r?.count) strapi.log.info(`[statistik] ${r.count} alte Besuche gelöscht`);
    },
    options: { rule: '45 3 * * *', tz: 'Europe/Berlin' },
  },
};
