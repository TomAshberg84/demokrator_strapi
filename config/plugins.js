// E-Mail über das eigene Postfach (SMTP). Zugangsdaten nur als Variablen in Strapi Cloud:
// SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, EMAIL_FROM, optional EMAIL_REPLY_TO.
// Ohne SMTP_HOST bleibt der Standardanbieter von Strapi (Cloud) aktiv.
module.exports = ({ env }) => ({
  // Eigener Menüpunkt „Management → Benutzer“ (src/plugins/management)
  management: { enabled: true, resolve: './src/plugins/management' },
  ...(env('SMTP_HOST')
    ? {
        email: {
          config: {
            provider: 'nodemailer',
            providerOptions: {
              host: env('SMTP_HOST'),
              port: env.int('SMTP_PORT', 465),
              secure: env.int('SMTP_PORT', 465) === 465,
              auth: { user: env('SMTP_USER'), pass: env('SMTP_PASS') },
            },
            settings: {
              defaultFrom: env('EMAIL_FROM', env('SMTP_USER')),
              defaultReplyTo: env('EMAIL_REPLY_TO', env('EMAIL_FROM', env('SMTP_USER'))),
            },
          },
        },
      }
    : {}),
});
