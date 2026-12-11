'use strict';

// Öffentliche Formulare der Website; Verwaltung im Strapi-Admin (Plugin „management“)
const offen = { auth: false };
module.exports = {
  routes: [
    { method: 'POST', path: '/botschafter', handler: 'anfrage.botschafter', config: offen },
    { method: 'POST', path: '/abgeordnete/anfrage', handler: 'anfrage.abgeordnete', config: offen },
    { method: 'GET', path: '/abgeordnete/verifiziert', handler: 'anfrage.verifiziert', config: offen },
  ],
};
