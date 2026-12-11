'use strict';

// Eigene Prüfung im Controller (Management-Sitzung), daher auth: false.
const offen = { auth: false };
module.exports = {
  routes: [
    { method: 'POST', path: '/management/einrichten/start', handler: 'management.einrichtenStart', config: offen },
    { method: 'POST', path: '/management/einrichten', handler: 'management.einrichten', config: offen },
    { method: 'POST', path: '/management/login', handler: 'management.login', config: offen },
    { method: 'POST', path: '/management/login/code', handler: 'management.loginCode', config: offen },
    { method: 'GET', path: '/management/me', handler: 'management.me', config: offen },
    { method: 'GET', path: '/management/analytics', handler: 'management.analytics', config: offen },
  ],
};
