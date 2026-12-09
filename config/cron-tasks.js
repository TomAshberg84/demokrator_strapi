'use strict';

const { importMembers } = require('../src/lib/members-import');

module.exports = {
  // Abgeordnete täglich um 4:30 aus Wikidata/Commons aktualisieren
  importMembers: {
    task: ({ strapi }) => importMembers(strapi),
    options: { rule: '30 4 * * *', tz: 'Europe/Berlin' },
  },
};
