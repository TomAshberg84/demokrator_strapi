import { Flex, Typography } from '@strapi/design-system';
import { Anfragen, Klein } from './Anfragen.jsx';

const SITE = 'https://www.demokrator.org';

const Abgeordnete = () => (
  <Anfragen
    art="abgeordnete"
    titel="Abgeordnete"
    untertitel="Anfragen von der Abgeordneten-Seite (Daten → Politik). Vor dem Verifizieren prüfen, z. B. per Rückruf über das Bundestagsbüro. Verifizierte sehen den Hinweis auf der Website nicht mehr."
    ziel="verifiziert"
    reiter={[{ titel: 'Abgeordnete anfragen' }, { titel: 'Abgeordnete verifiziert', knopf: 'Verifizieren' }]}
    annehmenText={(e) => `${e.abgeordneterName} ist verifiziert. Der Hinweis auf der Website verschwindet in wenigen Minuten.`}
    spalten={[
      {
        titel: 'Abgeordnete Person',
        wert: (e) => (
          <Flex direction="column" alignItems="flex-start">
            <Typography fontWeight="bold">{e.abgeordneterName}</Typography>
            <Klein>{e.fraktion || '–'}</Klein>
            <a href={`${SITE}/transparenz/politik/#${e.abgeordneter}`} target="_blank" rel="noopener noreferrer">
              <Klein>Seite ansehen ↗</Klein>
            </a>
          </Flex>
        ),
      },
      {
        titel: 'Anfrage von',
        wert: (e) => (
          <Flex direction="column" alignItems="flex-start">
            <Typography>{e.absender}</Typography>
            <Klein>{e.funktion === 'buero' ? 'Büro / Mitarbeit' : 'Abgeordnete Person selbst'}</Klein>
            <a href={`mailto:${e.email}`}>
              <Klein>{e.email}</Klein>
            </a>
            {e.telefon && <Klein>{e.telefon}</Klein>}
            {/@bundestag\.de$/i.test(e.email) && <Klein>✓ Adresse @bundestag.de</Klein>}
          </Flex>
        ),
      },
      { titel: 'Nachricht', breit: true, wert: (e) => <Typography style={{ whiteSpace: 'pre-wrap' }}>{e.nachricht || '–'}</Typography> },
    ]}
  />
);

export default Abgeordnete;
