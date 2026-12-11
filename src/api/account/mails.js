'use strict';

/**
 * E-Mails des Demokrators – ein gemeinsamer Rahmen im Stil der Website.
 *
 * Gebaut für Mailprogramme: Tabellen-Layout, alles inline, keine Bilder (das Logo sind vier
 * HTML-Balken), Systemschriften, Dark-Mode-fest (feste Hintergründe), Vorschautext im Posteingang.
 * Jede Mail gibt es auch als reinen Text.
 */

const FARBE = { papier: '#fafaf8', karte: '#ffffff', tinte: '#0f0f0f', weich: '#3a3a37', grau: '#6e6e6a', linie: '#e4e3de', akzent: '#ff5b3a' };
const SCHRIFT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const BREIT = "'Arial Black','Helvetica Neue',Helvetica,Arial,sans-serif";

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * Hörwellen-Logo: die vier Balken als Bild (von der Website), der Schriftzug als Text.
 * Als Bild, weil Mailprogramme im Dunkelmodus HTML-Farben umrechnen – aus Orange wurde dort Rot.
 */
const logo = (site) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td valign="middle"><img src="${esc(site)}/mail/logo.png" width="18" height="22" alt="" style="display:block;border:0;outline:none"></td>
<td valign="middle" style="padding-left:9px;font:800 19px/1 ${SCHRIFT};letter-spacing:-.02em;color:${FARBE.tinte}">demokrator</td></tr></table>`;

/** Großer Knopf (Outlook-fest über Tabelle) */
const knopf = (href, text, { dunkel = false } = {}) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 4px"><tr>
<td style="border-radius:999px;background:${dunkel ? FARBE.tinte : FARBE.akzent}">
<a href="${esc(href)}" style="display:inline-block;padding:16px 28px;font:700 16px/1 ${SCHRIFT};color:#ffffff;text-decoration:none;border-radius:999px">${esc(text)}&nbsp;&nbsp;&#8599;</a>
</td></tr></table>`;

const absatz = (html, { klein = false, grau = false } = {}) =>
  `<p style="margin:0 0 16px;font:${klein ? '14px/1.55' : '17px/1.55'} ${SCHRIFT};color:${grau ? FARBE.grau : FARBE.weich}">${html}</p>`;

/**
 * Rahmen jeder Mail.
 * @param {object} o
 * @param {string} o.vorschau   Text, den der Posteingang neben dem Betreff zeigt
 * @param {string} o.label      kleine Zeile über der Überschrift (z. B. „Befragung“)
 * @param {string} o.titel      große Überschrift (zwei Zeilen mit \n möglich)
 * @param {string} [o.akzent]   zweite Zeile der Überschrift in Orange
 * @param {string} o.inhalt     HTML des Hauptteils
 * @param {string} [o.fuss]     HTML unter der Karte (z. B. Abmelden)
 * @param {string} o.site       Adresse der Website
 */
function rahmen({ vorschau, label, titel, akzent, inhalt, fuss = '', site }) {
  return `<!doctype html>
<html lang="de" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light">
<title>${esc(titel)}</title>
<style>
  @media (max-width:560px){ .karte{padding:32px 22px !important} .titel{font-size:34px !important} }
  a{color:${FARBE.tinte}}
</style>
</head>
<body style="margin:0;padding:0;background:${FARBE.papier};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${FARBE.papier}">${esc(vorschau)}&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${FARBE.papier}">
<tr><td align="center" style="padding:36px 14px 48px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px">
    <tr><td style="padding:0 6px 22px"><a href="${esc(site)}" style="text-decoration:none">${logo(site)}</a></td></tr>
    <tr><td class="karte" style="background:${FARBE.karte};border:1px solid ${FARBE.linie};border-radius:18px;padding:44px 40px">
      ${label ? `<p style="margin:0 0 14px;font:600 12px/1 ui-monospace,'SF Mono',Menlo,monospace;letter-spacing:.08em;text-transform:uppercase;color:${FARBE.grau}">${esc(label)}</p>` : ''}
      <h1 class="titel" style="margin:0 0 26px;font:900 42px/0.98 ${BREIT};letter-spacing:-.03em;text-transform:uppercase;color:${FARBE.tinte}">${esc(titel)}${
        akzent ? `<br><span style="font:italic 400 42px/1.05 Georgia,'Times New Roman',serif;text-transform:none;letter-spacing:-.01em;color:${FARBE.akzent}">${esc(akzent)}</span>` : ''
      }</h1>
      ${inhalt}
    </td></tr>
    <tr><td style="padding:24px 6px 0;font:13px/1.6 ${SCHRIFT};color:${FARBE.grau}">
      ${fuss}
      <p style="margin:0">Demokrator · <a href="${esc(site)}" style="color:${FARBE.grau}">demokrator.org</a> · <a href="${esc(site)}/datenschutz/" style="color:${FARBE.grau}">Datenschutz</a></p>
      <p style="margin:6px 0 0;color:#a9a8a2">a Tom Ashberg project</p>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
}

const anrede = (du) => (du ? 'Hallo,' : 'Guten Tag,');

// ---------- Mails ----------

/** Nach der Befragung: Adresse bestätigen (Double-Opt-in) */
function bestaetigenMail({ link, du, site }) {
  const t = (a, b) => (du ? a : b);
  const text = [
    anrede(du),
    '',
    `danke, dass ${t('du', 'Sie')} bei der Befragung mitgemacht ${t('hast', 'haben')}.`,
    `Bitte ${t('bestätige deine', 'bestätigen Sie Ihre')} E-Mail-Adresse. Dann schicken wir ${t('dir', 'Ihnen')} die Ergebnisse, sobald sie ausgewertet sind:`,
    link,
    '',
    `${t('Deine', 'Ihre')} Antwort bleibt anonym und ist nicht mit dieser Adresse verknüpft.`,
    `Ohne Bestätigung schreiben wir ${t('dir', 'Ihnen')} nicht – wenn ${t('du', 'Sie')} das nicht warst, ${t('ignoriere', 'ignorieren Sie')} diese E-Mail einfach.`,
    '',
    'Demokrator',
    site,
  ].join('\n');
  const html = rahmen({
    site,
    vorschau: `Ein Klick noch – dann ${t('bekommst du', 'bekommen Sie')} die Ergebnisse der Befragung.`,
    label: 'Befragung',
    titel: 'Fast geschafft.',
    akzent: 'Ein Klick noch.',
    inhalt: [
      absatz(`Danke, dass ${t('du', 'Sie')} bei der Befragung mitgemacht ${t('hast', 'haben')}. Bitte ${t('bestätige deine', 'bestätigen Sie Ihre')} E-Mail-Adresse – dann schicken wir ${t('dir', 'Ihnen')} die Ergebnisse, sobald sie ausgewertet sind.`),
      knopf(link, 'E-Mail-Adresse bestätigen'),
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:30px 0 0;border-top:1px solid ${FARBE.linie}"><tr><td style="padding-top:20px">`,
      absatz(`<b style="color:${FARBE.tinte}">Anonym bleibt anonym.</b> ${t('Deine', 'Ihre')} Antwort ist nicht mit dieser Adresse verknüpft. Uns interessiert, was die Gesellschaft denkt – nicht, wer was denkt.`, { klein: true }),
      '</td></tr></table>',
    ].join('\n'),
    fuss: `<p style="margin:0 0 10px">Ohne Bestätigung schreiben wir ${t('dir', 'Ihnen')} nicht. ${t('Warst du das nicht', 'Waren Sie das nicht')}? Dann ${t('ignoriere', 'ignorieren Sie')} diese E-Mail einfach.</p>`,
  });
  return { subject: `Bitte ${t('bestätige deine', 'bestätigen Sie Ihre')} E-Mail-Adresse`, text, html };
}

/** Anmeldecode */
function codeMail({ code, du, neu, minuten, site }) {
  const t = (a, b) => (du ? a : b);
  const zweck = neu ? `um ${t('dein', 'Ihr')} Demokrator-Konto anzulegen` : `um ${t('dich', 'sich')} beim Demokrator anzumelden`;
  const text = [
    anrede(du),
    '',
    `${t('dein', 'Ihr')} Code lautet: ${code}`,
    '',
    `${t('Gib', 'Geben Sie')} ihn ein, ${zweck}. Er ist ${minuten} Minuten gültig.`,
    '',
    `Wenn ${t('du', 'Sie')} das nicht angefordert ${t('hast', 'haben')}, ${t('ignoriere', 'ignorieren Sie')} diese E-Mail einfach.`,
    '',
    'Demokrator',
    site,
  ].join('\n');
  const html = rahmen({
    site,
    vorschau: `${code} – gültig ${minuten} Minuten.`,
    label: neu ? 'Konto anlegen' : 'Anmelden',
    titel: t('Dein Code.', 'Ihr Code.'),
    inhalt: [
      // Ein zusammenhängender Text statt Einzelkästchen: lässt sich markieren und kopieren.
      `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 40px"><tr>
<td style="border:1px solid ${FARBE.linie};border-radius:14px;background:${FARBE.papier};padding:18px 26px">
<span style="font:800 38px/1 ui-monospace,'SF Mono',Menlo,Consolas,monospace;letter-spacing:.18em;color:${FARBE.tinte};-webkit-user-select:all;user-select:all">${esc(code)}</span>
</td></tr></table>`,
      absatz(`${t('Gib', 'Geben Sie')} ihn ein, ${zweck}. Er ist ${minuten} Minuten gültig.`),
    ].join('\n'),
    fuss: `<p style="margin:0 0 10px">${t('Nicht angefordert? Dann ignoriere', 'Nicht angefordert? Dann ignorieren Sie')} diese E-Mail einfach – ohne Code passiert nichts.</p>`,
  });
  return { subject: `${code} ist ${t('dein', 'Ihr')} Code für den Demokrator`, text, html };
}

/** Nach dem ersten Anmelden */
function willkommenMail({ abmelden, du, newsletter, site }) {
  const t = (a, b) => (du ? a : b);
  const satz = newsletter
    ? `Wir schreiben ${t('dir', 'Ihnen')}, wenn Ergebnisse veröffentlicht werden oder eine neue Befragung startet.`
    : `E-Mails ${t('bekommst du', 'bekommen Sie')} von uns nur, wenn ${t('du dich', 'Sie sich')} anmeld${t('est', 'en')}.`;
  const text = [
    anrede(du),
    '',
    `${t('dein', 'Ihr')} Demokrator-Konto ist eingerichtet. Dort ${t('siehst du', 'sehen Sie')} die Ergebnisse der Befragungen: ${site}/konto/`,
    satz,
    '',
    newsletter ? `Keine E-Mails mehr: ${abmelden}` : '',
    'Demokrator',
  ].join('\n');
  const html = rahmen({
    site,
    vorschau: `${t('Dein', 'Ihr')} Konto ist eingerichtet.`,
    label: 'Konto',
    titel: 'Willkommen.',
    akzent: t('Schön, dass du da bist.', 'Schön, dass Sie da sind.'),
    inhalt: [
      absatz(`${t('Dein', 'Ihr')} Demokrator-Konto ist eingerichtet. Dort ${t('siehst du', 'sehen Sie')} die Ergebnisse der Befragungen – und Zahlen zu ${t('deiner', 'Ihrer')} Region.`),
      absatz(satz),
      knopf(`${site}/konto/`, 'Zum Konto', { dunkel: true }),
    ].join('\n'),
    fuss: newsletter ? `<p style="margin:0 0 10px"><a href="${esc(abmelden)}" style="color:${FARBE.grau}">Keine E-Mails mehr</a></p>` : '',
  });
  return { subject: 'Willkommen beim Demokrator', text, html };
}

/** Kleine Antwortseite im Browser (Bestätigung, Abmeldung) im selben Stil */
function seite({ titel, akzent, text, link, linkText, site }) {
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titel)} – Demokrator</title></head>
<body style="margin:0;background:${FARBE.papier};color:${FARBE.tinte}">
<div style="max-width:560px;margin:0 auto;padding:72px 24px">
<div style="margin:0 0 56px"><a href="${esc(site)}" style="text-decoration:none">${logo(site)}</a></div>
<h1 style="margin:0 0 24px;font:900 clamp(40px,9vw,64px)/0.95 ${BREIT};letter-spacing:-.03em;text-transform:uppercase">${esc(titel)}${
    akzent ? `<br><span style="font:italic 400 clamp(40px,9vw,64px)/1.05 Georgia,serif;text-transform:none;color:${FARBE.akzent}">${esc(akzent)}</span>` : ''
  }</h1>
<p style="font:18px/1.55 ${SCHRIFT};color:${FARBE.weich};margin:0 0 32px">${text}</p>
${link ? knopf(link, linkText || 'Zur Website', { dunkel: true }) : ''}
</div></body></html>`;
}

/** Einladung zu management.demokrator.org (Passwort + Zwei-Faktor einrichten) */
function einladungMail({ link, name, rolle, tage, site }) {
  const wer = { superadmin: 'Super-Admin', kommune: 'Kommunalkonto', land: 'Landeskonto' }[rolle] || 'Management';
  const text = [
    name ? `Hallo ${name},` : 'Hallo,',
    '',
    `für Sie ist ein Zugang zu Demokrator Management eingerichtet (${wer}).`,
    'Verbinden Sie über diesen Link eine Authenticator-App (z. B. Google Authenticator, 1Password, Microsoft Authenticator). Danach melden Sie sich mit einem Code per E-Mail und dem Code aus der App an – ohne Passwort:',
    link,
    '',
    `Der Link ist ${tage} Tage gültig und funktioniert nur einmal.`,
    '',
    'Demokrator',
  ].join('\n');
  const html = rahmen({
    site,
    vorschau: `Ihr Zugang zu Demokrator Management (${wer}) – Authenticator-App verbinden.`,
    label: `Management · ${wer}`,
    titel: 'Ihr Zugang.',
    akzent: 'Zwei Minuten.',
    inhalt: [
      absatz(`${name ? `Hallo ${esc(name)}, f` : 'F'}ür Sie ist ein Zugang zu <b>Demokrator Management</b> eingerichtet. Verbinden Sie eine Authenticator-App – danach melden Sie sich mit einem Code per E-Mail und dem Code aus der App an. Ein Passwort gibt es nicht.`),
      knopf(link, 'Zugang einrichten'),
      absatz(`Der Link ist ${tage} Tage gültig und funktioniert nur einmal.`, { klein: true, grau: true }),
    ].join('\n'),
    fuss: '<p style="margin:0 0 10px">Nicht erwartet? Dann ignorieren Sie diese E-Mail – ohne Einrichtung passiert nichts.</p>',
  });
  return { subject: `Ihr Zugang zu Demokrator Management`, text, html };
}

/** Anmeldecode für management.demokrator.org */
function managementCodeMail({ code, minuten, site }) {
  const text = [`Ihr Code für Demokrator Management: ${code}`, '', `Er ist ${minuten} Minuten gültig. Dazu brauchen Sie den Code aus Ihrer Authenticator-App.`, '', 'Nicht angefordert? Dann ignorieren Sie diese E-Mail.', '', 'Demokrator'].join('\n');
  const html = rahmen({
    site,
    vorschau: `${code} – gültig ${minuten} Minuten.`,
    label: 'Management · Anmelden',
    titel: 'Ihr Code.',
    inhalt: [
      `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 40px"><tr>
<td style="border:1px solid ${FARBE.linie};border-radius:14px;background:${FARBE.papier};padding:18px 26px">
<span style="font:800 38px/1 ui-monospace,'SF Mono',Menlo,Consolas,monospace;letter-spacing:.18em;color:${FARBE.tinte};-webkit-user-select:all;user-select:all">${esc(code)}</span>
</td></tr></table>`,
      absatz(`Er ist ${minuten} Minuten gültig. Zusammen mit dem Code aus Ihrer Authenticator-App melden Sie sich bei Demokrator Management an.`),
    ].join('\n'),
    fuss: '<p style="margin:0 0 10px">Nicht angefordert? Dann ignorieren Sie diese E-Mail – ohne den Code aus Ihrer App kommt niemand hinein.</p>',
  });
  return { subject: `${code} ist Ihr Code für Demokrator Management`, text, html };
}

module.exports = { bestaetigenMail, codeMail, willkommenMail, einladungMail, managementCodeMail, seite, rahmen };
