import { User } from '@strapi/icons';

// Eigener Menüpunkt „Management“ in der linken Strapi-Leiste (nur für Super-Admins sichtbar)
export default {
  register(app) {
    app.addMenuLink({
      to: 'plugins/management',
      icon: User,
      intlLabel: { id: 'management.menu', defaultMessage: 'Management' },
      permissions: [{ action: 'plugin::management.verwalten', subject: null }],
      Component: () => import('./pages/Benutzer.jsx'),
    });
    app.registerPlugin({ id: 'management', name: 'Management' });
  },
  bootstrap() {},
  async registerTrads({ locales }) {
    return locales.map((locale) => ({ data: {}, locale }));
  },
};
