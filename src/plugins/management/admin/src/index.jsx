import { Briefcase, Discuss, User } from '@strapi/icons';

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
    app.addMenuLink({
      to: 'plugins/management-botschafter',
      icon: Discuss,
      intlLabel: { id: 'management.botschafter', defaultMessage: 'Botschafter' },
      permissions: [{ action: 'plugin::management.verwalten', subject: null }],
      Component: () => import('./pages/Botschafter.jsx'),
    });
    app.addMenuLink({
      to: 'plugins/management-abgeordnete',
      icon: Briefcase,
      intlLabel: { id: 'management.abgeordnete', defaultMessage: 'Abgeordnete' },
      permissions: [{ action: 'plugin::management.verwalten', subject: null }],
      Component: () => import('./pages/Abgeordnete.jsx'),
    });
    app.registerPlugin({ id: 'management', name: 'Management' });
  },
  bootstrap() {},
  async registerTrads({ locales }) {
    return locales.map((locale) => ({ data: {}, locale }));
  },
};
