'use strict';

// Einladung zu management.demokrator.org: neuer Einmal-Link (7 Tage), per E-Mail.
// Wird genutzt von: MANAGEMENT_ADMIN_EMAIL beim Start, neuem Eintrag in „Management-Benutzer“,
// und dem Schalter „Einladung senden“ im Strapi-Admin (z. B. zum Zurücksetzen).

const crypto = require('node:crypto');

const UID = 'api::management.management-user';
const TAGE = 7;

async function einladen(strapi, u, { zuruecksetzen = false } = {}) {
  const mails = require('../api/account/mails');
  const roh = crypto.randomBytes(32).toString('hex');
  const daten = {
    einladungHash: crypto.createHash('sha256').update(roh).digest('hex'),
    einladungBis: new Date(Date.now() + TAGE * 86400000),
    einladungSenden: false,
  };
  // Zurücksetzen: Passwort und Zwei-Faktor neu einrichten
  if (zuruecksetzen) Object.assign(daten, { status: 'eingeladen', passwortHash: null, totpGeheim: null, fehlversuche: 0, gesperrtBis: null });
  await strapi.db.query(UID).update({ where: { id: u.id }, data: daten });

  const basis = (process.env.MANAGEMENT_URL || 'https://management.demokrator.org/management').replace(/\/$/, '');
  const link = `${basis}/#/einrichten?t=${roh}`;
  const site = (process.env.SITE_URL || 'https://www.demokrator.org').replace(/\/$/, '');
  if (process.env.ACCOUNT_LOG_CODES === 'true' && !process.env.SMTP_HOST) {
    strapi.log.info(`[management] Einladung für ${u.email}: ${link}`);
    return;
  }
  try {
    await strapi.plugin('email').service('email').send({ to: u.email, ...mails.einladungMail({ link, name: u.name, rolle: u.rolle, tage: TAGE, site }) });
    strapi.log.info(`[management] Einladung an ${u.email} verschickt`);
  } catch (e) {
    strapi.log.error(`[management] Einladung an ${u.email} fehlgeschlagen: ${e.message}`);
  }
}

module.exports = { einladen, UID };
