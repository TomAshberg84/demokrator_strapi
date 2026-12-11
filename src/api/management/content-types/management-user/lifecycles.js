'use strict';

const { einladen } = require('../../../../lib/einladung');

// Im Strapi-Admin angelegt → Einladung geht automatisch raus.
// Schalter „einladungSenden“ → neue Einladung; bei aktiven Benutzern wird dabei Passwort + 2FA zurückgesetzt.
module.exports = {
  async afterCreate({ result }) {
    if (result?.status === 'eingeladen' && !result.einladungHash) await einladen(strapi, result);
  },
  async afterUpdate({ result }) {
    if (result?.einladungSenden) await einladen(strapi, result, { zuruecksetzen: true });
  },
};
