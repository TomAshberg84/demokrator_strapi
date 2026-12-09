'use strict';

const bootstrap = require('./bootstrap');
const rebuild = require('./lib/rebuild');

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
  },

  bootstrap,
};
