# Demokrator – Strapi

Redaktionssystem für [demokrator.org](https://www.demokrator.org) (Strapi 5, Community Edition).

## Inhalte

| Content-Type | Zweck |
|---|---|
| **Stimme** (`voice`) | Lebenswirklichkeiten der Tagesreise auf der Startseite, sortiert nach `order` |
| **Befragung** (`survey`) | Fragen für die Sprachbefragung. Genau eine ist **Masterfrage** und öffnet sich über „Mitmachen“. Wird eine neue Masterfrage gespeichert, verlieren alle anderen die Markierung. `backendPath` ist der Pfad, unter dem die .NET-API die Antworten speichert. |
| **Kommune** (`municipality`) | Teilnehmende Städte und Gemeinden |
| **News-Artikel** (`article`) | Berichte und Neuigkeiten, optional einer Kommune zugeordnet |

Alle vier sind öffentlich lesbar (`find`, `findOne`). Beim ersten Start legt `src/bootstrap.js` die Startinhalte aus `data/seed.json` an – aber nur, wenn der jeweilige Typ noch leer ist.

## Lokal starten

```bash
cp .env.example .env   # Secrets eintragen
npm install
npm run develop        # http://localhost:1337/admin
```

## Website-Build

Die Website (Repo `DEMOKRATOR`) liest die Inhalte beim Build. Nach dem Veröffentlichen, Zurückziehen oder Löschen von Inhalten löst Strapi nach 20 Sekunden einen neuen Build aus (`src/lib/rebuild.js`), sofern `GITHUB_DISPATCH_REPO` und `GITHUB_DISPATCH_TOKEN` gesetzt sind.

## Abgeordnete (Transparenz)

Content-Type `member` („Abgeordnete“), ohne Entwürfe. Der Import (`src/lib/members-import.js`) holt die Abgeordneten des 21. Bundestags aus Wikidata und die Foto-Lizenzen aus Wikimedia Commons:

- beim ersten Start, wenn noch keine Abgeordneten existieren
- danach täglich um 4:30 (Cron, abschalten mit `CRON_ENABLED=false`)

Der Import aktualisiert nur Name, Partei, Fraktion, Wahlkreis und das Commons-Foto. **Foto** (eigener Upload), **Bio** und **Ausblenden** (`hidden`) pflegt die Redaktion; diese Felder fasst er nie an. Mit **Gesperrt** (`locked`) bleibt ein Eintrag ganz unverändert. Wer aus dem Bundestag ausscheidet, wird auf `active = false` gesetzt und nicht gelöscht.
