'use strict';

// E-Mails direkt über das eigene Postfach (Strato, SMTP), am Strapi-E-Mail-Plugin vorbei.
// Variablen wie bei EllaCooper: SMTP_USERNAME, SMTP_PASSWORD (ältere Namen SMTP_USER, SMTP_PASS gehen auch),
// optional SMTP_HOST (Standard smtp.strato.de), SMTP_PORT (465), EMAIL_FROM (sonst der Benutzer), EMAIL_REPLY_TO.
// Ohne Benutzer fällt es auf das Strapi-E-Mail-Plugin zurück.

const nodemailer = require('nodemailer');

const benutzer = () => process.env.SMTP_USERNAME || process.env.SMTP_USER || '';
const passwort = () => process.env.SMTP_PASSWORD || process.env.SMTP_PASS || '';
const host = () => process.env.SMTP_HOST || 'smtp.strato.de';

let transport = null;
function smtp() {
  if (!benutzer()) return null;
  if (!transport) {
    const port = Number(process.env.SMTP_PORT || 465);
    transport = nodemailer.createTransport({
      host: host(),
      port,
      secure: port === 465,
      auth: { user: benutzer(), pass: passwort() },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
    });
  }
  return transport;
}

const absender = () => {
  const adresse = process.env.EMAIL_FROM || benutzer();
  if (!adresse) return undefined;
  return /</.test(adresse) ? adresse : `"Demokrator" <${adresse}>`;
};

/**
 * Schickt über SMTP_*; schlägt das fehl, über das Strapi-E-Mail-Plugin (Ersatzweg, Strapi-Cloud-Absender).
 * Rückgabe: { weg: 'smtp' | 'ersatz', fehler?: Fehlercode von SMTP (z. B. EAUTH, ETIMEDOUT, EENVELOPE) }
 */
async function sende({ to, subject, text, html }) {
  const t = smtp();
  if (t) {
    try {
      await t.sendMail({ from: absender(), replyTo: process.env.EMAIL_REPLY_TO || undefined, to, subject, text, html });
      return { weg: 'smtp' };
    } catch (e) {
      const fehler = e.code || e.responseCode || 'SMTP';
      strapi.log.error(`[mail] SMTP fehlgeschlagen (${fehler}, Absender ${absender()}): ${e.message}`);
      await strapi.plugin('email').service('email').send({ to, subject, text, html });
      return { weg: 'ersatz', fehler: String(fehler) };
    }
  }
  await strapi.plugin('email').service('email').send({ to, subject, text, html });
  return { weg: 'ersatz' };
}

/** Beim Start ins Log (ohne Geheimnisse): welcher Weg aktiv ist und ob Strato die Anmeldung annimmt. */
async function pruefen() {
  const t = smtp();
  if (!t) {
    strapi.log.warn('[mail] Kein SMTP_USERNAME gesetzt – E-Mails gehen über den Strapi-Standardversand.');
    return;
  }
  try {
    await t.verify();
    strapi.log.info(`[mail] SMTP bereit: ${host()} als ${benutzer()}, Absender ${absender()}`);
  } catch (e) {
    strapi.log.error(`[mail] SMTP-Anmeldung bei ${host()} als ${benutzer()} fehlgeschlagen (${e.code || e.responseCode || 'SMTP'}): ${e.message}`);
  }
}

module.exports = { sende, pruefen };
