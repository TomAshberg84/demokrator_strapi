'use strict';

// Öffentliche Endpunkte; die Anmeldung prüft der Controller selbst (Bearer-Token aus /verify).
// Keine Standard-CRUD-Routen: Konten sind nur im Admin sichtbar.
const offen = { auth: false };
module.exports = {
  routes: [
    { method: 'POST', path: '/accounts/eintragen', handler: 'account.eintragen', config: offen },
    { method: 'POST', path: '/accounts/code', handler: 'account.code', config: offen },
    { method: 'POST', path: '/accounts/verify', handler: 'account.verify', config: offen },
    { method: 'GET', path: '/accounts/me', handler: 'account.me', config: offen },
    { method: 'PUT', path: '/accounts/me', handler: 'account.update', config: offen },
    { method: 'POST', path: '/accounts/teilnahme', handler: 'account.teilnahme', config: offen },
    { method: 'DELETE', path: '/accounts/me', handler: 'account.remove', config: offen },
    { method: 'GET', path: '/accounts/bestaetigen', handler: 'account.bestaetigen', config: offen },
    { method: 'GET', path: '/accounts/unsubscribe', handler: 'account.unsubscribe', config: offen },
  ],
};
