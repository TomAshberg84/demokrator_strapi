'use strict';

/**
 * POST /api/botschafter            { vorname, name, email, social?, warum, website (Honigtopf, leer lassen) }
 * POST /api/abgeordnete/anfrage    { abgeordneter (slug), abgeordneterName, fraktion?, absender, funktion, email, telefon?, nachricht?, website }
 * GET  /api/abgeordnete/verifiziert → { slugs: [...] }  (nur Kennungen, damit die Website den Hinweis ausblendet)
 */

const { ipVon } = require('../../../lib/statistik');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const text = (s, n) => (typeof s === 'string' ? s.trim().slice(0, n) : '');

// höchstens 5 Formulare je IP und Stunde
const zaehler = new Map();
function zuViele(ip) {
  const jetzt = Date.now();
  const e = zaehler.get(ip);
  if (!e || e.bis < jetzt) {
    if (zaehler.size > 10000) zaehler.clear();
    zaehler.set(ip, { n: 1, bis: jetzt + 3600000 });
    return false;
  }
  return ++e.n > 5;
}

module.exports = {
  async botschafter(ctx) {
    const b = ctx.request.body || {};
    if (b.website) return (ctx.body = { ok: true }); // Bot
    const d = {
      vorname: text(b.vorname, 80),
      name: text(b.name, 80),
      email: text(b.email, 200).toLowerCase(),
      social: text(b.social, 300) || null,
      warum: text(b.warum, 1500),
    };
    if (!d.vorname || !d.name) return ctx.badRequest('Bitte Vor- und Nachnamen angeben.');
    if (!EMAIL_RE.test(d.email)) return ctx.badRequest('Bitte eine gültige E-Mail-Adresse angeben.');
    if (d.warum.length < 10) return ctx.badRequest('Bitte kurz schreiben, warum Sie Botschafter werden möchten.');
    if (zuViele(ipVon(ctx))) return ctx.tooManyRequests('Zu viele Anfragen – bitte später noch einmal.');
    const db = strapi.db.query('api::anfrage.botschafter');
    const da = await db.findOne({ where: { email: d.email } });
    if (da) await db.update({ where: { id: da.id }, data: { ...d, status: da.status } });
    else await db.create({ data: { ...d, status: 'angefragt' } });
    ctx.body = { ok: true };
  },

  async abgeordnete(ctx) {
    const b = ctx.request.body || {};
    if (b.website) return (ctx.body = { ok: true });
    const d = {
      abgeordneter: text(b.abgeordneter, 120).replace(/[^\w-]/g, ''),
      abgeordneterName: text(b.abgeordneterName, 160),
      fraktion: text(b.fraktion, 80) || null,
      absender: text(b.absender, 160),
      funktion: b.funktion === 'buero' ? 'buero' : 'selbst',
      email: text(b.email, 200).toLowerCase(),
      telefon: text(b.telefon, 40) || null,
      nachricht: text(b.nachricht, 1500) || null,
    };
    if (!d.abgeordneter || !d.abgeordneterName) return ctx.badRequest('Abgeordnete Person fehlt.');
    if (!d.absender) return ctx.badRequest('Bitte Ihren Namen angeben.');
    if (!EMAIL_RE.test(d.email)) return ctx.badRequest('Bitte eine gültige E-Mail-Adresse angeben.');
    if (zuViele(ipVon(ctx))) return ctx.tooManyRequests('Zu viele Anfragen – bitte später noch einmal.');
    await strapi.db.query('api::anfrage.abgeordneten-anfrage').create({ data: { ...d, status: 'angefragt' } });
    ctx.body = { ok: true };
  },

  async verifiziert(ctx) {
    const rows = await strapi.db
      .query('api::anfrage.abgeordneten-anfrage')
      .findMany({ where: { status: 'verifiziert' }, select: ['abgeordneter'] });
    ctx.set('Cache-Control', 'public, max-age=300');
    ctx.body = { slugs: [...new Set(rows.map((r) => r.abgeordneter))] };
  },
};
