/**
 * Mailversand per SMTP (Strato) auf Strapi Cloud – wie bei EllaCooper.
 *
 * Strapi Cloud übernimmt einen eigenen Mail-Provider nur aus genau dieser Datei und verschickt
 * sonst über seinen eingebauten Dienst. Die Datei muss eigenständig sein (keine relativen
 * requires): Strapi Cloud verschiebt sie beim Build in einen anderen Ordner. Sie wird mit
 * config/plugins.js zusammengeführt (dort steht u. a. das Management-Plugin).
 *
 * Zugangsdaten nur über Umgebungsvariablen in Strapi Cloud:
 * SMTP_USERNAME (oder SMTP_USER), SMTP_PASSWORD (oder SMTP_PASS), optional SMTP_HOST
 * (Standard smtp.strato.de), SMTP_PORT (465), EMAIL_FROM, EMAIL_REPLY_TO
 */
module.exports = ({ env }) => {
  const user = env('SMTP_USERNAME', env('SMTP_USER'));
  const pass = env('SMTP_PASSWORD', env('SMTP_PASS'));
  const port = env.int('SMTP_PORT', 465);
  const from = env('EMAIL_FROM', user);
  if (!user) return {};
  return {
    email: {
      config: {
        provider: 'nodemailer',
        providerOptions: {
          host: env('SMTP_HOST', 'smtp.strato.de'),
          port,
          // Port 465 = SSL von Anfang an, 587 = STARTTLS
          secure: port === 465,
          auth: { user, pass },
        },
        settings: {
          defaultFrom: /</.test(from || '') ? from : `Demokrator <${from}>`,
          defaultReplyTo: env('EMAIL_REPLY_TO', from),
        },
      },
    },
  };
};
