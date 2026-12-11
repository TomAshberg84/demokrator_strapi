import { useCallback, useEffect, useState } from 'react';
import { Layouts, useFetchClient } from '@strapi/strapi/admin';
import {
  Alert,
  Badge,
  Box,
  Button,
  Field,
  Flex,
  Main,
  SingleSelect,
  SingleSelectOption,
  Table,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
  Typography,
} from '@strapi/design-system';
import { ArrowClockwise, Lock, Plus, Trash } from '@strapi/icons';

const ROLLEN = { superadmin: 'Super-Admin', kommune: 'Kommunalkonto', land: 'Landeskonto' };
const datum = (d) => (d ? new Date(d).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : '–');

function Status({ u }) {
  if (u.status === 'gesperrt') return <Badge backgroundColor="danger100" textColor="danger700">Gesperrt</Badge>;
  if (u.appVerbunden) return <Badge backgroundColor="success100" textColor="success700">Aktiv · 2FA</Badge>;
  return <Badge backgroundColor="warning100" textColor="warning700">Wartet auf erste Anmeldung</Badge>;
}

const Benutzer = () => {
  const { get, post, put, del } = useFetchClient();
  const [liste, setListe] = useState(null);
  const [meldung, setMeldung] = useState(null);
  const [neu, setNeu] = useState({ email: '', name: '', rolle: 'superadmin', ags: '', land: '' });
  const [laeuft, setLaeuft] = useState(false);

  const laden = useCallback(async () => {
    try {
      const { data } = await get('/management/benutzer');
      setListe(data.benutzer);
    } catch (e) {
      setMeldung({ art: 'danger', text: e?.response?.data?.error?.message || 'Laden fehlgeschlagen' });
      setListe([]);
    }
  }, [get]);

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

  const anlegen = (e) => {
    e.preventDefault();
    aktion(async () => {
      await post('/management/benutzer', neu);
      setNeu({ email: '', name: '', rolle: 'superadmin', ags: '', land: '' });
    }, `${neu.email} angelegt. Die Person meldet sich unter management.demokrator.org mit dieser Adresse an und verbindet beim ersten Mal ihre Authenticator-App.`);
  };

  return (
    <Main>
      <Layouts.Header
        title="Benutzer"
        subtitle="Management · Zugänge zu management.demokrator.org (Code per E-Mail + Authenticator-App, kein Passwort)"
      />
      <Layouts.Content>
        {meldung && (
          <Box paddingBottom={4}>
            <Alert variant={meldung.art} closeLabel="Schließen" onClose={() => setMeldung(null)} title={meldung.art === 'success' ? 'Erledigt' : 'Fehler'}>
              {meldung.text}
            </Alert>
          </Box>
        )}

        <Box background="neutral0" hasRadius shadow="tableShadow" padding={6} marginBottom={6}>
          <Typography variant="delta" tag="h2">
            Neuer Benutzer
          </Typography>
          <Box paddingTop={1} paddingBottom={4}>
            <Typography variant="pi" textColor="neutral600">
              Es reicht die E-Mail-Adresse. Alles Weitere – Code per E-Mail, Authenticator-App – passiert bei der ersten Anmeldung.
            </Typography>
          </Box>
          <form onSubmit={anlegen}>
            <Flex gap={4} alignItems="flex-end" wrap="wrap">
              <Box style={{ flex: '2 1 260px' }}>
                <Field.Root name="email" required>
                  <Field.Label>E-Mail-Adresse</Field.Label>
                  <Field.Input type="email" value={neu.email} onChange={(e) => setNeu({ ...neu, email: e.target.value })} />
                </Field.Root>
              </Box>
              <Box style={{ flex: '1 1 180px' }}>
                <Field.Root name="name">
                  <Field.Label>Name (optional)</Field.Label>
                  <Field.Input value={neu.name} onChange={(e) => setNeu({ ...neu, name: e.target.value })} />
                </Field.Root>
              </Box>
              <Box style={{ flex: '1 1 180px' }}>
                <Field.Root name="rolle">
                  <Field.Label>Rolle</Field.Label>
                  <SingleSelect value={neu.rolle} onChange={(v) => setNeu({ ...neu, rolle: v })}>
                    {Object.entries(ROLLEN).map(([k, v]) => (
                      <SingleSelectOption key={k} value={k}>
                        {v}
                      </SingleSelectOption>
                    ))}
                  </SingleSelect>
                </Field.Root>
              </Box>
              {neu.rolle === 'kommune' && (
                <Box style={{ flex: '1 1 160px' }}>
                  <Field.Root name="ags" hint="8 Ziffern, z. B. 09187130">
                    <Field.Label>Gemeindeschlüssel</Field.Label>
                    <Field.Input value={neu.ags} onChange={(e) => setNeu({ ...neu, ags: e.target.value.replace(/\D/g, '').slice(0, 8) })} />
                    <Field.Hint />
                  </Field.Root>
                </Box>
              )}
              {neu.rolle === 'land' && (
                <Box style={{ flex: '1 1 140px' }}>
                  <Field.Root name="land" hint="2 Ziffern, z. B. 09 = Bayern">
                    <Field.Label>Landesschlüssel</Field.Label>
                    <Field.Input value={neu.land} onChange={(e) => setNeu({ ...neu, land: e.target.value.replace(/\D/g, '').slice(0, 2) })} />
                    <Field.Hint />
                  </Field.Root>
                </Box>
              )}
              <Button type="submit" startIcon={<Plus />} loading={laeuft} disabled={!neu.email}>
                Anlegen
              </Button>
            </Flex>
          </form>
        </Box>

        <Table colCount={6} rowCount={(liste?.length || 0) + 1}>
          <Thead>
            <Tr>
              <Th>
                <Typography variant="sigma">E-Mail</Typography>
              </Th>
              <Th>
                <Typography variant="sigma">Rolle</Typography>
              </Th>
              <Th>
                <Typography variant="sigma">Status</Typography>
              </Th>
              <Th>
                <Typography variant="sigma">Letzte Anmeldung</Typography>
              </Th>
              <Th>
                <Typography variant="sigma">Anmeldungen</Typography>
              </Th>
              <Th>
                <Typography variant="sigma">Aktionen</Typography>
              </Th>
            </Tr>
          </Thead>
          <Tbody>
            {liste === null ? (
              <Tr>
                <Td colSpan={6}>
                  <Typography>Lädt …</Typography>
                </Td>
              </Tr>
            ) : liste.length === 0 ? (
              <Tr>
                <Td colSpan={6}>
                  <Typography textColor="neutral600">Noch keine Benutzer. Oben die eigene E-Mail-Adresse als Super-Admin anlegen.</Typography>
                </Td>
              </Tr>
            ) : (
              liste.map((u) => (
                <Tr key={u.id}>
                  <Td>
                    <Flex direction="column" alignItems="flex-start">
                      <Typography fontWeight="bold">{u.email}</Typography>
                      {u.name && (
                        <Typography variant="pi" textColor="neutral600">
                          {u.name}
                        </Typography>
                      )}
                    </Flex>
                  </Td>
                  <Td>
                    <Typography>
                      {ROLLEN[u.rolle] || u.rolle}
                      {u.ags ? ` · ${u.ags}` : ''}
                      {u.land ? ` · Land ${u.land}` : ''}
                    </Typography>
                  </Td>
                  <Td>
                    <Status u={u} />
                  </Td>
                  <Td>
                    <Typography>{datum(u.lastLoginAt)}</Typography>
                  </Td>
                  <Td>
                    <Typography>{u.logins}</Typography>
                  </Td>
                  <Td>
                    <Flex gap={2}>
                      <Button
                        size="S"
                        variant="tertiary"
                        startIcon={<ArrowClockwise />}
                        disabled={laeuft}
                        onClick={() =>
                          window.confirm(`Zwei-Faktor für ${u.email} zurücksetzen? Beim nächsten Anmelden wird die Authenticator-App neu verbunden.`) &&
                          aktion(() => post(`/management/benutzer/${u.id}/zuruecksetzen`), `2FA für ${u.email} zurückgesetzt.`)
                        }
                      >
                        2FA zurücksetzen
                      </Button>
                      <Button
                        size="S"
                        variant="tertiary"
                        startIcon={<Lock />}
                        disabled={laeuft}
                        onClick={() =>
                          aktion(
                            () => put(`/management/benutzer/${u.id}`, { status: u.status === 'gesperrt' ? (u.appVerbunden ? 'aktiv' : 'eingeladen') : 'gesperrt' }),
                            u.status === 'gesperrt' ? `${u.email} entsperrt.` : `${u.email} gesperrt.`,
                          )
                        }
                      >
                        {u.status === 'gesperrt' ? 'Entsperren' : 'Sperren'}
                      </Button>
                      <Button
                        size="S"
                        variant="danger-light"
                        startIcon={<Trash />}
                        disabled={laeuft}
                        onClick={() =>
                          window.confirm(`${u.email} endgültig löschen?`) && aktion(() => del(`/management/benutzer/${u.id}`), `${u.email} gelöscht.`)
                        }
                      >
                        Löschen
                      </Button>
                    </Flex>
                  </Td>
                </Tr>
              ))
            )}
          </Tbody>
        </Table>
      </Layouts.Content>
    </Main>
  );
};

export default Benutzer;
