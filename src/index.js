'use strict';

const bootstrap = require('./bootstrap');
const rebuild = require('./lib/rebuild');
const fourtytwo = require('./lib/fourtytwo');
const abgeordnete = require('./lib/abgeordneten-befragungen');

module.exports = {
  register({ strapi }) {
    // Es gibt immer nur eine Masterfrage: Wird eine Befragung als Masterfrage
    // gespeichert, verlieren alle anderen die Markierung.
    strapi.documents.use(async (ctx, next) => {
      const result = await next();
      if (
        ctx.uid === 'api::survey.survey' &&
        ['create', 'update', 'publish'].includes(ctx.action) &&
        result?.documentId
      ) {
        const current = await strapi.db
          .query('api::survey.survey')
          .findOne({ where: { documentId: result.documentId, isMaster: true } });
        if (current) {
          await strapi.db.query('api::survey.survey').updateMany({
            where: { isMaster: true, documentId: { $ne: result.documentId } },
            data: { isMaster: false },
          });
        }
      }
      return result;
    });

    // Website neu bauen, wenn veröffentlichte Inhalte sich ändern
    strapi.documents.use(rebuild(strapi));

    // Befragungen mit fourtytwo (Sprachdienst in Kamata) abgleichen
    strapi.documents.use(fourtytwo.middleware(strapi));

    // Abgeordnetenbefragungen nachziehen, wenn sich Abgeordnete ändern
    strapi.documents.use(abgeordnete.middleware(strapi));
  },

  async bootstrap(ctx) {
    await bootstrap(ctx);
    // Beim Start einmal abgleichen (im Hintergrund, blockiert den Start nicht)
    setTimeout(() => fourtytwo.abgleichen(ctx.strapi), 5000);
    // Eine Befragung je Abgeordnetem anlegen bzw. abgleichen (im Hintergrund)
    setTimeout(() => abgeordnete.beimStart(ctx.strapi).catch((e) => ctx.strapi.log.error(`[abgeordnete] ${e.message}`)), 8000);
  },
};
