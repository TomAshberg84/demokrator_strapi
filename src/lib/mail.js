'use strict';

// E-Mails direkt über das eigene Postfach (SMTP_*), am Strapi-E-Mail-Plugin vorbei:
// Strapi Cloud setzt dort seinen eigenen Absender ein. Absender: EMAIL_FROM (sonst SMTP_USER).
// Ohne SMTP_HOST (lokal) fällt es auf das Strapi-E-Mail-Plugin zurück.

const nodemailer = require('nodemailer');

let transport = null;
function smtp() {
  if (!process.env.SMTP_HOST) return null;
  if (!transport) {
    const port = Number(process.env.SMTP_PORT || 465);
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
    });
  }
  return transport;
}

const absender = () => {
  const adresse = process.env.EMAIL_FROM || process.env.SMTP_USER;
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

module.exports = { sende };
