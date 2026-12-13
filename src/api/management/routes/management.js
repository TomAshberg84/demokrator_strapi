'use strict';

// Eigene Prüfung im Controller (Management-Sitzung), daher auth: false.
const offen = { auth: false };
module.exports = {
  routes: [
    { method: 'POST', path: '/management/login', handler: 'management.login', config: offen },
    { method: 'POST', path: '/management/login/code', handler: 'management.loginCode', config: offen },
    { method: 'POST', path: '/management/einrichten', handler: 'management.einrichten', config: offen },
    { method: 'GET', path: '/management/me', handler: 'management.me', config: offen },
    { method: 'GET', path: '/management/analytics', handler: 'management.analytics', config: offen },
    // QDesigner: Befragungen anlegen und ändern (nur Super-Admins)
    { method: 'GET', path: '/management/befragungen', handler: 'qdesigner.liste', config: offen },
    { method: 'POST', path: '/management/befragungen', handler: 'qdesigner.anlegen', config: offen },
    { method: 'PUT', path: '/management/befragungen/:id', handler: 'qdesigner.aendern', config: offen },
    { method: 'GET', path: '/management/befragungen/:id/auswertung', handler: 'qdesigner.auswertung', config: offen },
    { method: 'POST', path: '/management/befragungen/:id/beenden', handler: 'qdesigner.beenden', config: offen },
    // QAnalyzer: Vektorraum der Befragung (Kamata, Freigabe #analyse)
    { method: 'GET', path: '/management/befragungen/:id/vektorraum', handler: 'qdesigner.vektorraum', config: offen },
    { method: 'POST', path: '/management/befragungen/:id/vektorraum', handler: 'qdesigner.vektorraum', config: offen },
    { method: 'GET', path: '/management/befragungen/:id/vektorraum/:raum', handler: 'qdesigner.vektorraum', config: offen },
    { method: 'DELETE', path: '/management/befragungen/:id/vektorraum/:raum', handler: 'qdesigner.vektorraum', config: offen },
    { method: 'GET', path: '/management/befragungen/:id/vektorraum/:raum/gegenueberstellungen', handler: 'qdesigner.gegenueberstellung', config: offen },
    { method: 'POST', path: '/management/befragungen/:id/vektorraum/:raum/gegenueberstellungen', handler: 'qdesigner.gegenueberstellung', config: offen },
    { method: 'GET', path: '/management/befragungen/:id/vektorraum/:raum/gegenueberstellungen/:gg', handler: 'qdesigner.gegenueberstellung', config: offen },
    { method: 'DELETE', path: '/management/befragungen/:id/vektorraum/:raum/gegenueberstellungen/:gg', handler: 'qdesigner.gegenueberstellung', config: offen },
    { method: 'GET', path: '/management/befragungen/:id/gespraech', handler: 'qdesigner.gespraech', config: offen },
    { method: 'POST', path: '/management/befragungen/:id/gespraech', handler: 'qdesigner.gespraech', config: offen },
    { method: 'DELETE', path: '/management/befragungen/:id/gespraech', handler: 'qdesigner.gespraech', config: offen },
    // News: Beiträge als Markdown, Entwurf → Veröffentlichen (nur Super-Admins)
    { method: 'GET', path: '/management/news', handler: 'news.liste', config: offen },
    { method: 'POST', path: '/management/news', handler: 'news.anlegen', config: offen },
    { method: 'POST', path: '/management/news/bild', handler: 'news.bild', config: offen },
    { method: 'GET', path: '/management/news/:id', handler: 'news.lesen', config: offen },
    { method: 'PUT', path: '/management/news/:id', handler: 'news.aendern', config: offen },
    { method: 'DELETE', path: '/management/news/:id', handler: 'news.loeschen', config: offen },
    { method: 'POST', path: '/management/news/:id/veroeffentlichen', handler: 'news.veroeffentlichen', config: offen },
    { method: 'POST', path: '/management/news/:id/zurueckziehen', handler: 'news.zurueckziehen', config: offen },
  ],
};
