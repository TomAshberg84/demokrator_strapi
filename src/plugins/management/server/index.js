'use strict';

/**
 * Strapi-Menüpunkt „Management → Benutzer“: Zugänge zu management.demokrator.org verwalten.
 * Nur Strapi-Super-Admins (Rolle „Super Admin“). Die Benutzer liegen in api::management.management-user;
 * Geheimnisse (App-Schlüssel, Codes) werden hier nie ausgegeben.
 */

const UID = 'api::management.management-user';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const nurSuperAdmin = (ctx) => (ctx.state.user?.roles || []).some((r) => r.code === 'strapi-super-admin');
const zeile = (u) => ({
  id: u.id,
  email: u.email,
  name: u.name || '',
  rolle: u.rolle,
  ags: u.ags || '',
  land: u.land || '',
  status: u.status,
  appVerbunden: u.status === 'aktiv' && !!u.totpGeheim,
  lastLoginAt: u.lastLoginAt || null,
  logins: u.logins || 0,
  createdAt: u.createdAt,
});

function daten(b, neu) {
  const d = {};
  if (neu || 'email' in b) {
    const email = String(b.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email)) throw new Error('E-Mail-Adresse ungültig');
    d.email = email;
  }
  if ('name' in b) d.name = String(b.name || '').trim().slice(0, 120) || null;
  if (neu || 'rolle' in b) {
    d.rolle = ['superadmin', 'kommune', 'land'].includes(b.rolle) ? b.rolle : 'superadmin';
  }
  if ('ags' in b) {
    const a = String(b.ags || '').trim();
    if (a && !/^\d{8}$/.test(a)) throw new Error('Gemeindeschlüssel: 8 Ziffern');
    d.ags = a || null;
  }
  if ('land' in b) {
    const l = String(b.land || '').trim();
    if (l && !/^\d{2}$/.test(l)) throw new Error('Landesschlüssel: 2 Ziffern');
    d.land = l || null;
  }
  if ('status' in b && ['eingeladen', 'aktiv', 'gesperrt'].includes(b.status)) d.status = b.status;
  return d;
}

const controller = {
  async liste(ctx) {
    if (!nurSuperAdmin(ctx)) return ctx.forbidden('Nur für Super-Admins');
    const alle = await strapi.db.query(UID).findMany({ orderBy: { createdAt: 'desc' } });
    ctx.body = { benutzer: alle.map(zeile) };
  },
  async anlegen(ctx) {
    if (!nurSuperAdmin(ctx)) return ctx.forbidden('Nur für Super-Admins');
    let d;
    try {
      d = daten(ctx.request.body || {}, true);
    } catch (e) {
      return ctx.badRequest(e.message);
    }
    if (await strapi.db.query(UID).findOne({ where: { email: d.email } })) return ctx.badRequest('Diese E-Mail-Adresse gibt es schon');
    const u = await strapi.db.query(UID).create({ data: { ...d, status: 'eingeladen' } });
    ctx.body = { benutzer: zeile(u) };
  },
  async aendern(ctx) {
    if (!nurSuperAdmin(ctx)) return ctx.forbidden('Nur für Super-Admins');
    const id = Number(ctx.params.id);
    let d;
    try {
      d = daten(ctx.request.body || {}, false);
    } catch (e) {
      return ctx.badRequest(e.message);
    }
    delete d.email;
    const u = await strapi.db.query(UID).update({ where: { id }, data: d });
    if (!u) return ctx.notFound();
    ctx.body = { benutzer: zeile(u) };
  },
  /** Zwei-Faktor zurücksetzen: beim nächsten Anmelden wird die App neu verbunden */
  async zuruecksetzen(ctx) {
    if (!nurSuperAdmin(ctx)) return ctx.forbidden('Nur für Super-Admins');
    const u = await strapi.db.query(UID).update({
      where: { id: Number(ctx.params.id) },
      data: { status: 'eingeladen', totpGeheim: null, codeHash: null, codeBis: null, fehlversuche: 0, gesperrtBis: null },
    });
    if (!u) return ctx.notFound();
    ctx.body = { benutzer: zeile(u) };
  },
  async loeschen(ctx) {
    if (!nurSuperAdmin(ctx)) return ctx.forbidden('Nur für Super-Admins');
    await strapi.db.query(UID).delete({ where: { id: Number(ctx.params.id) } });
    ctx.body = { ok: true };
  },
};

// Botschafter und Abgeordnete: Anfragen von der Website, hier annehmen/verifizieren
const ARTEN = {
  botschafter: { uid: 'api::anfrage.botschafter', ziel: 'botschafter', am: 'bestaetigtAm' },
  abgeordnete: { uid: 'api::anfrage.abgeordneten-anfrage', ziel: 'verifiziert', am: 'verifiziertAm' },
};
const art = (ctx) => ARTEN[ctx.params.art];
const anfragen = {
  async liste(ctx) {
    if (!nurSuperAdmin(ctx)) return ctx.forbidden('Nur für Super-Admins');
    const a = art(ctx);
    if (!a) return ctx.notFound();
    ctx.body = { eintraege: await strapi.db.query(a.uid).findMany({ orderBy: { createdAt: 'desc' } }) };
  },
  async annehmen(ctx) {
    if (!nurSuperAdmin(ctx)) return ctx.forbidden('Nur für Super-Admins');
    const a = art(ctx);
    if (!a) return ctx.notFound();
    const e = await strapi.db.query(a.uid).update({ where: { id: Number(ctx.params.id) }, data: { status: a.ziel, [a.am]: new Date() } });
    if (!e) return ctx.notFound();
    ctx.body = { eintrag: e };
  },
  async zurueck(ctx) {
    if (!nurSuperAdmin(ctx)) return ctx.forbidden('Nur für Super-Admins');
    const a = art(ctx);
    if (!a) return ctx.notFound();
    const e = await strapi.db.query(a.uid).update({ where: { id: Number(ctx.params.id) }, data: { status: 'angefragt', [a.am]: null } });
    if (!e) return ctx.notFound();
    ctx.body = { eintrag: e };
  },
  async loeschen(ctx) {
    if (!nurSuperAdmin(ctx)) return ctx.forbidden('Nur für Super-Admins');
    const a = art(ctx);
    if (!a) return ctx.notFound();
    await strapi.db.query(a.uid).delete({ where: { id: Number(ctx.params.id) } });
    ctx.body = { ok: true };
  },
};

const pol = { policies: ['admin::isAuthenticatedAdmin'] };

module.exports = {
  register() {},
  async bootstrap({ strapi }) {
    // Recht „Benutzer verwalten“ – Super-Admins haben es automatisch; steuert die Sichtbarkeit des Menüpunkts
    await strapi.service('admin::permission').actionProvider.registerMany([
      { section: 'plugins', displayName: 'Benutzer verwalten', uid: 'verwalten', pluginName: 'management' },
    ]);
  },
  controllers: { benutzer: controller, anfragen },
  routes: {
    admin: {
      type: 'admin',
      routes: [
        { method: 'GET', path: '/benutzer', handler: 'benutzer.liste', config: pol },
        { method: 'POST', path: '/benutzer', handler: 'benutzer.anlegen', config: pol },
        { method: 'PUT', path: '/benutzer/:id', handler: 'benutzer.aendern', config: pol },
        { method: 'POST', path: '/benutzer/:id/zuruecksetzen', handler: 'benutzer.zuruecksetzen', config: pol },
        { method: 'DELETE', path: '/benutzer/:id', handler: 'benutzer.loeschen', config: pol },
        { method: 'GET', path: '/anfragen/:art', handler: 'anfragen.liste', config: pol },
        { method: 'POST', path: '/anfragen/:art/:id/annehmen', handler: 'anfragen.annehmen', config: pol },
        { method: 'POST', path: '/anfragen/:art/:id/zurueck', handler: 'anfragen.zurueck', config: pol },
        { method: 'DELETE', path: '/anfragen/:art/:id', handler: 'anfragen.loeschen', config: pol },
      ],
    },
  },
};
