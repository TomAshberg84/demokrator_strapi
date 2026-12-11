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
    });
  }
  return transport;
}

const absender = () => {
  const adresse = process.env.EMAIL_FROM || process.env.SMTP_USER;
  if (!adresse) return undefined;
  return /</.test(adresse) ? adresse : `"Demokrator" <${adresse}>`;
};

async function sende({ to, subject, text, html }) {
  const t = smtp();
  if (!t) return strapi.plugin('email').service('email').send({ to, subject, text, html });
  return t.sendMail({ from: absender(), replyTo: process.env.EMAIL_REPLY_TO || undefined, to, subject, text, html });
}

module.exports = { sende };
