import { useCallback, useEffect, useState } from 'react';
import { Layouts, useFetchClient } from '@strapi/strapi/admin';
import { Alert, Badge, Box, Button, Flex, Main, Table, Tabs, Tbody, Td, Th, Thead, Tr, Typography } from '@strapi/design-system';
import { ArrowLeft, Check, Trash } from '@strapi/icons';

const datum = (d) => (d ? new Date(d).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : '–');

/**
 * Zwei Reiter: offene Anfragen | angenommene (Botschafter / verifizierte Abgeordnete).
 * spalten: [{ titel, wert: (eintrag) => ReactNode }]
 */
export function Anfragen({ art, titel, untertitel, reiter, ziel, annehmenText, spalten }) {
  const { get, post, del } = useFetchClient();
  const [liste, setListe] = useState(null);
  const [meldung, setMeldung] = useState(null);
  const [laeuft, setLaeuft] = useState(false);

  const laden = useCallback(async () => {
    try {
      const { data } = await get(`/management/anfragen/${art}`);
      setListe(data.eintraege);
    } catch (e) {
      setMeldung({ art: 'danger', text: e?.response?.data?.error?.message || 'Laden fehlgeschlagen' });
      setListe([]);
    }
  }, [get, art]);

  useEffect(() => {
    laden();
  }, [laden]);

  const aktion = async (fn, erfolg) => {
    setMeldung(null);
    setLaeuft(true);
    try {
      await fn();
      setMeldung({ art: 'success', text: erfolg });
      await laden();
    } catch (e) {
      setMeldung({ art: 'danger', text: e?.response?.data?.error?.message || 'Das hat nicht geklappt' });
    } finally {
      setLaeuft(false);
    }
  };

  const offen = (liste || []).filter((e) => e.status === 'angefragt');
  const fertig = (liste || []).filter((e) => e.status === ziel);

  const tabelle = (eintraege, istOffen) => (
    <Table colCount={spalten.length + 2} rowCount={eintraege.length + 1}>
      <Thead>
        <Tr>
          {spalten.map((s) => (
            <Th key={s.titel}>
              <Typography variant="sigma">{s.titel}</Typography>
            </Th>
          ))}
          <Th>
            <Typography variant="sigma">{istOffen ? 'Eingegangen' : 'Seit'}</Typography>
          </Th>
          <Th>
            <Typography variant="sigma">Aktionen</Typography>
          </Th>
        </Tr>
      </Thead>
      <Tbody>
        {liste === null ? (
          <Tr>
            <Td colSpan={spalten.length + 2}>
              <Typography>Lädt …</Typography>
            </Td>
          </Tr>
        ) : eintraege.length === 0 ? (
          <Tr>
            <Td colSpan={spalten.length + 2}>
              <Typography textColor="neutral600">{istOffen ? 'Keine offenen Anfragen.' : 'Noch niemand.'}</Typography>
            </Td>
          </Tr>
        ) : (
          eintraege.map((e) => (
            <Tr key={e.id}>
              {spalten.map((s) => (
                <Td key={s.titel} style={{ whiteSpace: 'normal', verticalAlign: 'top', maxWidth: s.breit ? 420 : 260 }}>
                  {s.wert(e)}
                </Td>
              ))}
              <Td style={{ verticalAlign: 'top' }}>
                <Typography>{datum(istOffen ? e.createdAt : e.bestaetigtAm || e.verifiziertAm)}</Typography>
              </Td>
              <Td style={{ verticalAlign: 'top' }}>
                <Flex gap={2}>
                  {istOffen ? (
                    <Button size="S" startIcon={<Check />} disabled={laeuft} onClick={() => aktion(() => post(`/management/anfragen/${art}/${e.id}/annehmen`), annehmenText(e))}>
                      {reiter[1].knopf}
                    </Button>
                  ) : (
                    <Button
                      size="S"
                      variant="tertiary"
                      startIcon={<ArrowLeft />}
                      disabled={laeuft}
                      onClick={() => aktion(() => post(`/management/anfragen/${art}/${e.id}/zurueck`), 'Zurück zu den Anfragen verschoben.')}
                    >
                      Zurück zu Anfragen
                    </Button>
                  )}
                  <Button
                    size="S"
                    variant="danger-light"
                    startIcon={<Trash />}
                    disabled={laeuft}
                    onClick={() => window.confirm('Eintrag endgültig löschen?') && aktion(() => del(`/management/anfragen/${art}/${e.id}`), 'Gelöscht.')}
                  >
                    {istOffen ? 'Ablehnen' : 'Löschen'}
                  </Button>
                </Flex>
              </Td>
            </Tr>
          ))
        )}
      </Tbody>
    </Table>
  );

  return (
    <Main>
      <Layouts.Header title={titel} subtitle={untertitel} />
      <Layouts.Content>
        {meldung && (
          <Box paddingBottom={4}>
            <Alert variant={meldung.art} closeLabel="Schließen" onClose={() => setMeldung(null)} title={meldung.art === 'success' ? 'Erledigt' : 'Fehler'}>
              {meldung.text}
            </Alert>
          </Box>
        )}
        <Tabs.Root defaultValue="offen">
          <Tabs.List aria-label={titel}>
            <Tabs.Trigger value="offen">
              {reiter[0].titel} {offen.length > 0 && <Badge marginLeft={2}>{offen.length}</Badge>}
            </Tabs.Trigger>
            <Tabs.Trigger value="fertig">
              {reiter[1].titel} {fertig.length > 0 && <Badge marginLeft={2}>{fertig.length}</Badge>}
            </Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="offen">
            <Box paddingTop={4}>{tabelle(offen, true)}</Box>
          </Tabs.Content>
          <Tabs.Content value="fertig">
            <Box paddingTop={4}>{tabelle(fertig, false)}</Box>
          </Tabs.Content>
        </Tabs.Root>
      </Layouts.Content>
    </Main>
  );
}

export const Klein = ({ children }) => (
  <Typography variant="pi" textColor="neutral600" style={{ display: 'block', whiteSpace: 'pre-wrap' }}>
    {children}
  </Typography>
);
