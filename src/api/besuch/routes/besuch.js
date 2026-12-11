'use strict';

module.exports = {
  routes: [{ method: 'POST', path: '/statistik', handler: 'besuch.hit', config: { auth: false } }],
};
