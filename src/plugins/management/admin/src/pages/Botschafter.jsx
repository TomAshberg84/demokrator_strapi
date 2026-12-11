import { Flex, Typography } from '@strapi/design-system';
import { Anfragen, Klein } from './Anfragen.jsx';

const link = (s) => (/^https?:\/\//.test(s) ? s : null);

const Botschafter = () => (
  <Anfragen
    art="botschafter"
    titel="Botschafter"
    untertitel="Bewerbungen über demokrator.org/botschafter – annehmen oder ablehnen"
    ziel="botschafter"
    reiter={[{ titel: 'Botschafter anfragen' }, { titel: 'Botschafter', knopf: 'Annehmen' }]}
    annehmenText={(e) => `${e.vorname} ${e.name} ist jetzt Botschafter.`}
    spalten={[
      {
        titel: 'Name',
        wert: (e) => (
          <Flex direction="column" alignItems="flex-start">
            <Typography fontWeight="bold">
              {e.vorname} {e.name}
            </Typography>
            <a href={`mailto:${e.email}`}>
              <Klein>{e.email}</Klein>
            </a>
          </Flex>
        ),
      },
      {
        titel: 'Social Media',
        wert: (e) =>
          e.social ? (
            link(e.social) ? (
              <a href={e.social} target="_blank" rel="noopener noreferrer">
                <Klein>{e.social}</Klein>
              </a>
            ) : (
              <Klein>{e.social}</Klein>
            )
          ) : (
            <Klein>–</Klein>
          ),
      },
      { titel: 'Warum', breit: true, wert: (e) => <Typography style={{ whiteSpace: 'pre-wrap' }}>{e.warum}</Typography> },
    ]}
  />
);

export default Botschafter;
