'use strict';

// Löst nach Änderungen an veröffentlichten Inhalten einen neuen Build der
// Website aus (GitHub Actions → Azure Static Web Apps).
//
// Benötigte Umgebungsvariablen:
//   GITHUB_DISPATCH_REPO   z. B. TomAshberg84/DEMOKRATOR
//   GITHUB_DISPATCH_TOKEN  Fine-grained PAT mit "Contents: Read and write" auf dieses Repo

const WATCHED = new Set([
  'api::voice.voice',
  'api::survey.survey',
  'api::article.article',
  'api::municipality.municipality',
  'api::member.member',
  'api::legal.legal',
  'api::startseite.startseite',
]);
// Abgeordnete haben kein Entwurfsmodell: dort zählen create/update direkt.
const ACTIONS = new Set(['publish', 'unpublish', 'delete', 'discardDraft']);
const DIRECT = new Set(['api::member.member']);
const DIRECT_ACTIONS = new Set(['create', 'update', 'delete']);
const DEBOUNCE_MS = 20_000;

let timer = null;

async function dispatch(strapi) {
  const repo = process.env.GITHUB_DISPATCH_REPO;
  const token = process.env.GITHUB_DISPATCH_TOKEN;
  if (!repo || !token) {
    strapi.log.info('[rebuild] GITHUB_DISPATCH_* nicht gesetzt – kein Website-Build ausgelöst.');
    return;
  }
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/dispatches`, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify({ event_type: 'strapi-publish' }),
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    strapi.log.info('[rebuild] Website-Build ausgelöst.');
  } catch (e) {
    strapi.log.error(`[rebuild] Website-Build fehlgeschlagen: ${e.message}`);
  }
}

module.exports = (strapi) => async (ctx, next) => {
  const result = await next();
  if (WATCHED.has(ctx.uid) && (DIRECT.has(ctx.uid) ? DIRECT_ACTIONS : ACTIONS).has(ctx.action)) {
    clearTimeout(timer);
    timer = setTimeout(() => dispatch(strapi), DEBOUNCE_MS);
  }
  return result;
};
