// E-Mail über das eigene Postfach (Strato, SMTP). Zugangsdaten nur als Variablen in Strapi Cloud:
// SMTP_USERNAME (oder SMTP_USER), SMTP_PASSWORD (oder SMTP_PASS), optional SMTP_HOST (Standard smtp.strato.de),
// SMTP_PORT, EMAIL_FROM, EMAIL_REPLY_TO. Ohne Benutzer bleibt der Standardanbieter von Strapi aktiv.
// Auf Strapi Cloud gilt config/env/production/plugins.js (eigenständige Kopie dieser Einstellungen).
module.exports = ({ env }) => ({
  // Eigener Menüpunkt „Management → Benutzer“ (src/plugins/management)
  management: { enabled: true, resolve: './src/plugins/management' },
  ...(env('SMTP_USERNAME', env('SMTP_USER'))
    ? {
        email: {
          config: {
            provider: 'nodemailer',
            providerOptions: {
              host: env('SMTP_HOST', 'smtp.strato.de'),
              port: env.int('SMTP_PORT', 465),
              secure: env.int('SMTP_PORT', 465) === 465,
              auth: { user: env('SMTP_USERNAME', env('SMTP_USER')), pass: env('SMTP_PASSWORD', env('SMTP_PASS')) },
            },
            settings: {
              defaultFrom: env('EMAIL_FROM', env('SMTP_USERNAME', env('SMTP_USER'))),
              defaultReplyTo: env('EMAIL_REPLY_TO', env('EMAIL_FROM', env('SMTP_USERNAME', env('SMTP_USER')))),
            },
          },
        },
      }
    : {}),
});
