// Strapi Cloud liest die E-Mail-Konfiguration nur aus config/env/production/plugins.js –
// sonst bleibt dort der eingebaute Cloud-Absender aktiv. Gleiche Einstellungen wie config/plugins.js.
module.exports = require('../../plugins');
