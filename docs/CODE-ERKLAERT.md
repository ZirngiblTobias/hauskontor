# So funktioniert Hauskontor

Diese Anleitung erklärt die komplette App von oben nach unten: welche Teile es gibt, wie sie zusammenspielen und was in jeder Datei passiert. Sie setzt keine Webentwickler-Erfahrung voraus – wer schon mal ein Skript geschrieben oder einen Server betrieben hat, kommt gut mit.

**Inhalt**

1. [Das große Bild](#1-das-große-bild)
2. [Ordnerstruktur](#2-ordnerstruktur)
3. [Was passiert bei einer Buchung? (Ein Durchlauf)](#3-was-passiert-bei-einer-buchung-ein-durchlauf)
4. [Die Geldlogik](#4-die-geldlogik)
5. [Die Datenbank](#5-die-datenbank)
6. [Backend Datei für Datei](#6-backend-datei-für-datei)
7. [Frontend Datei für Datei](#7-frontend-datei-für-datei)
8. [Wiederkehrende Ausgaben im Detail](#8-wiederkehrende-ausgaben-im-detail)
9. [Sicherheit](#9-sicherheit)
10. [Tests](#10-tests)
11. [Typische Erweiterungen (Kochrezepte)](#11-typische-erweiterungen-kochrezepte)
12. [Glossar](#12-glossar)

---

## 1. Das große Bild

Die App besteht aus drei Schichten:

```text
┌─────────────────────────────┐
│  iPhone / Browser           │   public/  → HTML, CSS, JavaScript
│  (Frontend, „die Oberfläche“)│   zeigt Daten an, nimmt Eingaben entgegen
└──────────────┬──────────────┘
               │  HTTP + JSON   z. B.  POST /api/transactions  {"amount": 12.5, …}
┌──────────────▼──────────────┐
│  Node.js-Server (Backend)   │   server.js + src/
│  Express                    │   prüft Eingaben, rechnet, entscheidet
└──────────────┬──────────────┘
               │  SQL
┌──────────────▼──────────────┐
│  SQLite-Datenbank           │   eine Datei: household.db
└─────────────────────────────┘
```

**Frontend:** Alles, was im Browser läuft. Der Server liefert einmal `index.html`, `styles.css` und die JavaScript-Dateien aus. Danach holt sich die Seite die Daten per `fetch()` als JSON und baut die Oberfläche selbst zusammen. Es gibt keinen Build-Schritt (kein React, kein Webpack): Was in `public/` liegt, ist genau das, was der Browser bekommt.

**Backend:** Ein kleiner Webserver in Node.js mit dem Framework Express. Er stellt eine **API** bereit – eine Liste von Adressen wie `/api/summary`, die JSON zurückgeben oder annehmen. Das Backend ist die einzige Stelle, die die Datenbank anfasst, und es prüft jede Eingabe, bevor etwas gespeichert wird.

**Datenbank:** SQLite ist eine vollwertige SQL-Datenbank, die in einer einzigen Datei lebt. Kein eigener Datenbankserver, keine Benutzerverwaltung – ideal für eine Ein-Personen- oder Familien-App. Backup = Datei kopieren (oder JSON-Export in der App).

> **Faustregel:** Das Frontend *zeigt* und *fragt*, das Backend *prüft* und *speichert*. Rechnungen, die für die Daten wichtig sind (Guthaben, Fälligkeiten), passieren immer im Backend.

---

## 2. Ordnerstruktur

```text
hauskontor/
├── server.js                 Einstiegspunkt: Konfiguration lesen, Server starten
├── src/                      Backend-Code
│   ├── create-app.js         baut die Express-App zusammen (Middleware + Routen)
│   ├── db.js                 Datenbank öffnen, Tabellen, Migrationen
│   ├── recurrence.js         reine Datumslogik für wiederkehrende Termine
│   ├── validation.js         Eingaben prüfen, Euro → Cent, Fehlerklassen
│   ├── categories.js         die festen Kategorien
│   ├── security.js           Sicherheitsheader, CSRF-Schutz und optionaler Login
│   ├── services/
│   │   └── recurring.js      fällige Fixkosten verbuchen
│   └── routes/               ein Modul pro Themenbereich der API
│       ├── summary.js        Monatsübersicht, Kategorien
│       ├── transactions.js   Buchungen
│       ├── budgets-goals.js  Budgets und Sparziele
│       ├── pots.js           Spartöpfe und Umbuchungen
│       ├── recurring.js      Fixkosten-Regeln
│       └── backup.js         Export und Import
├── public/                   Frontend (wird 1:1 an den Browser ausgeliefert)
│   ├── index.html            Grundgerüst der Seite und alle Dialoge
│   ├── styles.css            komplettes Design inkl. Dunkelmodus
│   ├── icons.svg             Symbole (Lucide) als SVG-Sprite
│   ├── manifest.json         Infos für „Zum Home-Bildschirm“
│   ├── icons/                App-Icon: icon-source.svg (Vorlage), icon.svg, PNGs
│   └── js/
│       ├── main.js           Start, Laden, Monatswahl, Navigation, Backup
│       ├── state.js          gemeinsamer Zustand (zuletzt geladene Daten)
│       ├── api.js            Verbindung zum Server
│       ├── ui.js             Toasts, Dialoge, Rückfragen
│       ├── utils.js          Formatierung, HTML-Helfer, Kategorie-Emojis
│       ├── theme-init.js     setzt Hell/Dunkel vor dem ersten Zeichnen
│       ├── overview.js       Übersicht und „Ausgaben nach Kategorie“
│       ├── transactions.js   Buchungsformular, Liste, CSV
│       ├── budgets.js        Budgets
│       ├── recurring.js      Fixkosten
│       └── savings.js        Spartöpfe und Sparziele
├── demo/                     Browser-Demo: echter Server-Code + SQLite als WebAssembly
├── test/                     automatische Tests
├── docs/                     diese Dokumentation
├── Dockerfile, compose.yaml  Container-Betrieb
└── package.json              Projektinfos, Abhängigkeiten, npm-Befehle
```

**Warum so viele Dateien?** Jede Datei hat genau eine Aufgabe. Wer etwas an den Spartöpfen ändern will, schaut in `src/routes/pots.js` (Server) und `public/js/savings.js` (Oberfläche) – und muss den Rest nicht verstehen.

---

## 3. Was passiert bei einer Buchung? (Ein Durchlauf)

Am besten versteht man die App, wenn man einer Aktion von Anfang bis Ende folgt. Beispiel: Du trägst auf dem iPhone „12,50 € Lebensmittel“ ein und tippst auf *Buchung speichern*.

**1. Browser – `public/js/transactions.js`**

```js
onSubmit($('#transactionForm'), async (form) => {
  const amount = parseEuro(form.amount.value);        // "12,50" → 12.5
  ...
  await post('/api/transactions', { kind: 'expense', amount, category: 'Lebensmittel', ... });
  await reload();
});
```

`parseEuro` versteht deutsche Schreibweisen („12,50“, „1.234,56“). `post()` aus `api.js` schickt die Daten als JSON an den Server.

**2. Netzwerk** – Der Browser sendet:

```http
POST /api/transactions
Content-Type: application/json

{"kind":"expense","amount":12.5,"category":"Lebensmittel","description":"","booked_on":"2026-12-03","pot_id":null}
```

**3. Server – Middleware-Kette in `src/create-app.js`**

Jede Anfrage läuft der Reihe nach durch „Middleware“-Funktionen – wie Stationen an einem Fließband:

1. `securityHeaders()` hängt Schutzheader an die Antwort
2. optional `basicAuth()` prüft den Login
3. `express.json()` wandelt den JSON-Text in ein JavaScript-Objekt (`req.body`)
4. der Router für `/api/transactions` übernimmt

**4. Server – `src/routes/transactions.js`**

```js
router.post('/', (req, res) => {
  const cents = toCents(body.amount);               // 12.5 → 1250
  if (... ungültig ...) throw badRequest('Bitte Betrag, Art, Kategorie und Datum prüfen.');
  const created = createTransaction({ ... });       // INSERT in die Datenbank
  res.status(201).json(created);                    // 201 = "angelegt"
});
```

Wird ein Fehler geworfen (`throw badRequest(...)`), landet er automatisch im zentralen Fehler-Handler am Ende von `create-app.js`. Der macht daraus `{"error": "Bitte Betrag … prüfen."}` mit Status 400 – und genau diese Meldung erscheint dann im Toast auf dem iPhone.

**5. Datenbank** – `INSERT INTO transactions(...) VALUES (...)`. Ist ein Spartopf gewählt, wird in derselben Transaktion eine Topf-Bewegung angelegt (entweder beides oder nichts).

**6. Zurück im Browser** – `reload()` (aus `state.js`) ruft `load()` in `main.js` auf. Das holt `/api/summary` und `/api/recurring` neu und zeichnet alle Bereiche neu. Ein Toast „Buchung gespeichert“ erscheint.

Dieses Muster – **Formular → `post()` → Route prüft & speichert → `reload()` zeichnet neu** – ist bei *allen* Aktionen der App gleich.

---

## 4. Die Geldlogik

### Beträge sind immer ganze Cent

In der Datenbank steht nie `12.5`, sondern `1250`. Grund: Computer rechnen mit Kommazahlen ungenau (`0.1 + 0.2 = 0.30000000000000004`). Mit ganzen Cent kann das nicht passieren. Umgerechnet wird nur an den Rändern:

- **rein:** `toCents()` in `src/validation.js` (Euro → Cent, mit Prüfung)
- **raus:** `eur()` in `public/js/utils.js` (Cent → „12,50 €“)

### Die Monatsbilanz

```text
Überschuss = Einnahmen − Ausgaben − Sparen
```

„Sparen“ ist technisch eine **Ausgabenkategorie**: Das Geld verlässt dein Girokonto. Damit die Übersicht trotzdem aussagekräftig ist, wird es getrennt ausgewiesen:

| Kennzahl  | Berechnung (in `src/routes/summary.js`)            |
|-----------|----------------------------------------------------|
| Einnahmen | Summe aller Buchungen mit `kind = 'income'`         |
| Ausgaben  | Summe aller Ausgaben *außer* Kategorie „Sparen“     |
| Gespart   | Summe aller Ausgaben *mit* Kategorie „Sparen“       |
| Überschuss| Einnahmen − Ausgaben − Gespart                      |
| Sparquote | Gespart ÷ Einnahmen (nur Anzeige im Frontend)       |

### Spartöpfe – virtuelle Unterkonten

Ein Spartopf hat **kein gespeichertes Guthaben**. Das Guthaben ist immer die Summe aller Bewegungen in `pot_movements`:

```sql
SELECT COALESCE(SUM(amount_cents), 0) FROM pot_movements WHERE pot_id = ?
```

So kann ein Guthaben nie „auseinanderlaufen“. Es gibt vier Arten von Bewegungen:

| Bewegung   | Entsteht durch                                         | Wirkung auf die Monatsbilanz |
|------------|--------------------------------------------------------|------------------------------|
| Einzahlung | Buchung mit Kategorie „Sparen“ + Topf **oder** Topf-Dialog „Einzahlen“ | nur bei der Sparen-Buchung |
| Ausgabe    | normale Ausgabe mit gewähltem Topf                      | ja, normale Ausgabe          |
| Entnahme   | Topf-Dialog „Entnehmen“                                 | nein                         |
| Umbuchung  | Topf A → Topf B (zwei Bewegungen mit gleichem `transfer_key`) | nein                    |

Wichtig: Einzahlungen/Entnahmen über den Topf-Dialog sind reine *Umverteilung* – sie ändern Einnahmen und Ausgaben nicht. Wer echtes Geld vom Girokonto aufs Sparkonto schiebt, bucht besser „Sparen“ mit Topf, dann stimmt auch die Monatsbilanz.

### Sparziele

Sparziele sind bewusst simpel: ein Name, ein Zielbetrag, ein Stand, den du von Hand pflegst. Sie hängen an keiner Buchung und beeinflussen keine Summen.

---

## 5. Die Datenbank

### Tabellen

```text
transactions            jede Einnahme und Ausgabe
  id, kind ('income'|'expense'), amount_cents, category, description,
  booked_on (YYYY-MM-DD), pot_id → savings_pots, created_at

savings_pots            Spartöpfe
  id, name, color, target_cents, created_at

pot_movements           jede Bewegung in einem Topf (+ oder −)
  id, pot_id → savings_pots, amount_cents (mit Vorzeichen), movement_type,
  description, booked_on, transaction_id → transactions, transfer_key

budgets                 ein Monatslimit pro Kategorie
  id, category (eindeutig), amount_cents

savings_goals           Sparziele
  id, name, target_cents, current_cents, created_at

recurring_rules         Fixkosten-Regeln
  id, description, amount_cents, category, interval, day_of_month,
  first_due, next_due, mode ('automatic'|'suggest'), status ('active'|'paused'|'ended')

recurring_occurrences   jeder einzelne Termin einer Regel
  id, rule_id → recurring_rules, due_on, transaction_id → transactions,
  status ('booked'|'pending'|'skipped'), description, amount_cents, category

schema_migrations       welche Migrationen schon gelaufen sind
```

### Fremdschlüssel und „ON DELETE“

Ein Pfeil `→` oben ist ein Fremdschlüssel: Der Wert muss auf eine existierende Zeile zeigen. Was beim Löschen passiert, regelt die Datenbank selbst:

- Buchung löschen → die zugehörige Topf-Bewegung wird **mitgelöscht** (`ON DELETE CASCADE`). Das Guthaben stimmt sofort wieder.
- Buchung löschen, die aus einer Fixkosten-Regel stammt → der Termin bleibt als „gebucht“ stehen, nur der Verweis wird geleert (`ON DELETE SET NULL`). Dadurch wird er **nicht erneut** gebucht.
- Spartopf löschen → nur erlaubt, wenn das Guthaben 0 ist.

SQLite prüft Fremdschlüssel nur mit `PRAGMA foreign_keys = ON` – das wird in `src/db.js` beim Öffnen gesetzt.

### Datumswerte als Text

Daten werden als Text `"2026-12-03"` gespeichert. Das klingt primitiv, hat aber einen großen Vorteil: Solche Strings lassen sich direkt vergleichen und sortieren (`"2026-11-30" < "2026-12-01"`). Ein Monat ist einfach `booked_on >= '2026-12-01' AND booked_on < '2027-01-01'`.

### Migrationen

Datenbanken auf bestehenden Servern sollen bei einem Update nicht gelöscht werden. Deshalb gibt es in `src/db.js`:

1. `BASE_SCHEMA` – legt fehlende Tabellen an (`CREATE TABLE IF NOT EXISTS`). Wird nie verändert.
2. `MIGRATIONS` – eine nummerierte Liste von Änderungen. Beim Start prüft `runMigrations()` in der Tabelle `schema_migrations`, welche schon gelaufen sind, und führt nur die neuen aus – jede in einer eigenen Transaktion.

Eine neue Spalte hinzufügen = einen neuen Eintrag mit der nächsthöheren Nummer anhängen (siehe [Kochrezepte](#11-typische-erweiterungen-kochrezepte)).

---

## 6. Backend Datei für Datei

### `server.js` – der Startknopf

- Liest die Umgebungsvariablen (`PORT`, `DB_PATH`, `APP_TIMEZONE`, `AUTH_USER` …) in ein `config`-Objekt.
- Ruft `createApp(config)` auf und startet den HTTP-Server mit `app.listen()`.
- Verarbeitet fällige Fixkosten beim Start und danach **stündlich** (`setInterval`). Zusätzlich passiert das bei jedem Laden der Übersicht – die stündliche Runde sorgt nur dafür, dass Buchungen auch entstehen, wenn niemand die App öffnet.
- Fährt bei `SIGTERM` (z. B. `docker compose stop`) sauber herunter und schließt die Datenbank.

### `src/create-app.js` – die Montagehalle

Die Funktion `createApp()` erzeugt die Datenbankverbindung, den Fixkosten-Service und die Express-App. Sie ist bewusst eine Funktion statt globalem Code: Die Tests rufen sie mit `dbPath: ':memory:'` (Datenbank nur im Arbeitsspeicher) und einer festen Uhrzeit auf.

Das Objekt `ctx = { db, today, recurring }` wird an jedes Routen-Modul übergeben. So braucht kein Modul globale Variablen. `today()` liefert das heutige Datum in der eingestellten Zeitzone – in den Tests lässt sich die Uhr dadurch beliebig verstellen.

Wichtige Details:

- `/api/health` liegt **vor** dem Login, damit der Docker-Healthcheck ohne Passwort funktioniert.
- Die Backup-Routen kommen **vor** dem normalen JSON-Parser, weil sie ein größeres Limit (25 MB statt 1 MB) brauchen.
- `app.get('/{*splat}')` liefert für jede unbekannte Adresse `index.html` aus.
- Der **Fehler-Handler** ganz am Ende fängt alle Exceptions. Erwartete Fehler (`HttpError` mit Status 400/404/409) gehen mit ihrer Meldung an den Browser. Unerwartete Fehler (Status 500) werden ins Server-Log geschrieben, der Browser bekommt nur eine allgemeine Meldung – so verraten Fehlermeldungen keine Interna.

### `src/db.js` – Datenbank

- `openDatabase(path)` öffnet die Datei, setzt die Pragmas (`journal_mode = WAL` für Robustheit, `foreign_keys = ON`, `busy_timeout`) und führt Schema + Migrationen aus.
- `potBalance(db, potId)` berechnet ein Topf-Guthaben – wird von mehreren Routen gebraucht.
- `SCHEMA_VERSION` ist die höchste Migrationsnummer und wird ins Backup geschrieben.

**Zu better-sqlite3:** Die Bibliothek arbeitet *synchron*. `db.prepare(sql)` erzeugt eine vorbereitete Abfrage, `.run()` führt sie aus (INSERT/UPDATE/DELETE), `.get()` liefert eine Zeile, `.all()` alle Zeilen. Die `?`-Platzhalter werden sicher befüllt – SQL-Injection ist damit ausgeschlossen. `db.transaction(fn)` macht aus einer Funktion eine Transaktion: Wirft sie einen Fehler, wird alles darin zurückgerollt.

### `src/validation.js` – Türsteher

- `parseEuro()` und `toCents()` – siehe [Geldlogik](#4-die-geldlogik). Beträge über 100 Mio. € oder negative Werte werden abgelehnt.
- `parseId()` – macht aus `"17"` die Zahl 17, alles andere wird `null`.
- `cleanText(value, max)` – Leerzeichen abschneiden, auf Maximallänge kürzen.
- `HttpError`, `badRequest()`, `notFound()`, `conflict()` – Fehler mit HTTP-Status zum Werfen.

### `src/recurrence.js` – Kalenderrechnen

Reine Funktionen ohne Datenbank – deshalb leicht zu testen. Details in [Abschnitt 8](#8-wiederkehrende-ausgaben-im-detail).

### `src/services/recurring.js` – Fixkosten verbuchen

`processRecurring(today)` geht alle aktiven Regeln durch und legt für jeden fälligen Termin entweder eine Buchung (automatisch) oder einen Vorschlag an. Jede Regel wird in einer Transaktion verarbeitet. Ebenfalls Abschnitt 8.

### `src/routes/*.js` – die API

Jedes Modul exportiert eine Funktion, die einen Express-`Router` zurückgibt. Aufbau immer gleich:

```js
module.exports = function xyzRoutes({ db }) {
  const router = express.Router();
  const insertSomething = db.prepare('INSERT ...');   // SQL einmal vorbereiten

  router.post('/', (req, res) => {
    // 1. Eingaben lesen und prüfen  → bei Fehler: throw badRequest(...)
    // 2. Datenbank ändern
    // 3. Antwort senden            → res.status(201).json(...)
  });

  return router;
};
```

| Datei | Wofür | Besonderheiten |
|-------|-------|----------------|
| `summary.js` | Monatsübersicht, Kategorien | verarbeitet vorher fällige Fixkosten |
| `transactions.js` | Buchungen anlegen/löschen | Topf-Guthaben prüfen, Buchung + Topf-Bewegung atomar |
| `budgets-goals.js` | Budgets, Sparziele | Budget pro Kategorie wird überschrieben (`ON CONFLICT … DO UPDATE`) |
| `pots.js` | Spartöpfe, Bewegungen, Umbuchungen | Guthabenprüfung *innerhalb* der Transaktion |
| `recurring.js` | Fixkosten-Regeln | Pausieren, Bearbeiten, Vorschläge buchen/überspringen |
| `backup.js` | Export/Import | Tabellen in Fremdschlüssel-Reihenfolge, abwärtskompatibel |

Die vollständige Liste aller Endpunkte steht in [API.md](API.md).

### `src/security.js`

Siehe [Abschnitt 9](#9-sicherheit).

---

## 7. Frontend Datei für Datei

### Wie die Seite startet

1. Der Browser lädt `index.html`. Im `<head>` läuft sofort `theme-init.js` und setzt `data-theme="dark"` oder `"light"` – noch bevor etwas gezeichnet wird (sonst würde es kurz weiß aufblitzen).
2. Am Ende lädt `<script type="module" src="/js/main.js">`. **ES-Module** sind normales JavaScript, das andere Dateien per `import` einbindet – der Browser lädt die übrigen Dateien selbst nach.
3. `init()` in `main.js` lädt die Kategorien, richtet alle Bereiche ein (`setupTransactions()`, `setupBudgets()` …) und ruft `load()` auf.
4. `load()` holt `/api/summary` und `/api/recurring` **parallel**, legt die Antworten in `state` ab und ruft alle `render…()`-Funktionen auf.

### Das Prinzip: Daten rein, Oberfläche neu zeichnen

Die App merkt sich keinen komplizierten Zustand. Nach *jeder* Änderung wird einfach alles neu vom Server geholt und neu gezeichnet (`reload()`). Das ist bei dieser Datenmenge schnell genug und verhindert, dass Anzeige und Datenbank jemals voneinander abweichen.

Jeder Bereich hat deshalb zwei Funktionen:

- `setupXyz()` – einmal beim Start: Buttons und Formulare mit Funktionen verbinden
- `renderXyz()` – nach jedem Laden: HTML aus `state.summary` / `state.recurring` erzeugen

### `main.js`

Start, `load()`, Monatsnavigation (‹ ›, Tippen auf den Monatsnamen öffnet die native Auswahl), Hell/Dunkel-Umschalter, Backup-Export/-Import, Hervorhebung in der unteren Navigation (per `IntersectionObserver`: welcher Bereich ist gerade sichtbar?) und automatisches Neuladen, wenn du die App nach längerer Zeit wieder öffnest (`visibilitychange`).

### `state.js`

Ein einfaches Objekt mit dem gewählten Monat, den Kategorien und den zuletzt geladenen Daten. Außerdem `reload()`, das jedes Modul nach einer Änderung aufrufen kann, ohne `main.js` importieren zu müssen (sonst gäbe es einen Import-Kreis).

### `api.js`

`api(url, { method, body })` ruft `fetch()` auf, verschickt JSON und wirft bei einem Fehlerstatus einen `Error` mit der deutschen Meldung des Servers. Dazu die Kurzformen `get`, `post`, `patch`, `del`.

### `ui.js`

- `toast(text, 'ok'|'error')` – die kurze Meldung unten
- `attempt(action, successMessage)` – führt etwas aus, zeigt bei Erfolg einen Toast und bei Fehler die Fehlermeldung. Fast jeder Button nutzt das.
- `onSubmit(form, handler)` – Formular abschicken, Button währenddessen sperren (kein Doppel-Speichern bei Doppeltipp)
- `openDialog`, `closeDialog`, `setupDialogs` – die nativen `<dialog>`-Fenster; Tippen auf den dunklen Hintergrund schließt sie
- `confirmAction(text, { confirmLabel })` – Rückfrage im eigenen Dialog. Gibt ein Promise zurück, deshalb immer mit `await`: `if (!(await confirmAction('Löschen?'))) return;`

### `utils.js`

- **Geld:** `eur()`, `signedEur()`, `parseEuro()`, `centsToInput()`
- **Datum:** `todayISO()`, `shiftMonth()`, `formatMonth()`, `formatDate()`, `formatDay()`
- **HTML:** `html`…`` und `element()` – siehe unten
- **Kategorien:** `CATEGORY_ICONS` (die Emojis) und `categoryIcon()`
- `fillSelect()` füllt ein Auswahlfeld und behält die bisherige Auswahl

#### Der `html`-Helfer – Schutz vor eingeschleustem Code

Die Oberfläche wird aus HTML-Text zusammengesetzt. Gefährlich wäre, wenn jemand als Notiz `<img src=x onerror=alert(1)>` einträgt und das ungeprüft ins HTML wandert. Deshalb gibt es das Template-Tag `html`:

```js
row.innerHTML = html`<strong>${t.category}</strong><small>${t.description}</small>`;
```

Alles in `${…}` wird automatisch „escaped“ (`<` wird zu `&lt;` usw.) und damit als Text angezeigt, nie als Code ausgeführt. Nur verschachtelte `html`…``-Ergebnisse und `icon()` bleiben echtes HTML. Zusätzlich verbietet die Content-Security-Policy des Servers fremde Skripte.

### `overview.js`, `transactions.js`, `budgets.js`, `recurring.js`, `savings.js`

Je ein Bereich der Seite, alle nach dem `setup`/`render`-Muster. Nennenswert:

- **transactions.js** gruppiert die Buchungen nach Tag und zeigt pro Tag die Summe. Der CSV-Export nutzt Semikolon und ein BOM-Zeichen, damit deutsches Excel Spalten und Umlaute korrekt erkennt. Zellen, die mit `=`, `+`, `-` oder `@` beginnen, bekommen ein `'` vorangestellt, damit Excel sie nicht als Formel ausführt.
- **budgets.js** färbt den Balken ab 85 % orange und bei Überschreitung rot.
- **recurring.js** – Tippen auf eine Regel öffnet den Bearbeiten-Dialog; dort gibt es auch *Pausieren/Fortsetzen* und *Beenden*.
- **savings.js** – Spartöpfe, Umbuchungen, „Letzte Bewegungen“ und Sparziele.

### `styles.css`

Das Stylesheet ist in sieben nummerierte Abschnitte gegliedert (Überschrift oben in der Datei). Ein paar Techniken:

- **CSS-Variablen** (`--bg`, `--accent` …) definieren alle Farben einmal. `[data-theme='dark']` überschreibt sie – mehr braucht der Dunkelmodus nicht.
- **Spalten-Trick:** Auf dem Desktop gibt es zwei Spalten (`.col-left`, `.col-right`). Auf dem Handy werden sie per `display: contents` „aufgelöst“, und die Bereiche bekommen über `order` eine sinnvolle Reihenfolge (Buchung → Kategorien → Budgets → Fixkosten → Sparen → Liste).
- **iPhone-Details:** `env(safe-area-inset-*)` hält Abstand zur Notch und zum Home-Balken. Eingabefelder haben 16 px Schrift, sonst zoomt Safari beim Antippen hinein. Betragsfelder nutzen `inputmode="decimal"` für die Zahlentastatur mit Komma.

---

## 8. Wiederkehrende Ausgaben im Detail

### Begriffe

- **Regel** (`recurring_rules`): „Miete, 950 €, monatlich am 3.“
- **Termin** (`recurring_occurrences`): „Miete am 03.12.2026“ – mit Status *booked* (gebucht), *pending* (Vorschlag) oder *skipped* (übersprungen)
- `next_due`: der nächste noch nicht verarbeitete Termin der Regel

### Ablauf von `processRecurring(heute)`

```text
für jede aktive Regel:
    termin = regel.next_due
    solange termin <= heute:
        wenn Termin noch nicht existiert:
            Modus "automatisch"  → Ausgabe in transactions + Termin "booked"
            Modus "Vorschlag"    → Termin "pending" (noch keine Ausgabe)
        termin = nächster Termin
    regel.next_due = termin
```

Läuft bei jedem Aufruf von `/api/summary` und `/api/recurring`, beim Serverstart und stündlich.

**Schutz vor Doppelbuchungen:** `UNIQUE(rule_id, due_on)` in der Tabelle `recurring_occurrences`. Selbst wenn zwei Aufrufe gleichzeitig laufen, kann die Datenbank jeden Termin nur einmal anlegen.

**Momentaufnahme:** Jeder Termin speichert Bezeichnung, Betrag und Kategorie zum Zeitpunkt seiner Entstehung. Erhöhst du später die Miete in der Regel, bleiben bereits offene Vorschläge beim alten Betrag.

### Datumsregeln (`src/recurrence.js`)

| Funktion | Aufgabe | Beispiel |
|----------|---------|----------|
| `firstScheduledDate()` | erster Termin einer neuen Regel | Start 01.11., Tag 3 → 03.11. |
| `nextOccurrence()` | Termin danach | monatlich: 03.11. → 03.12. |
| `addMonthsDay()` | Monate addieren, Tag ggf. kürzen | Tag 31 im Februar → 28./29.02. |
| `firstDueAfter()` | vorspulen ohne zu buchen | nach Pause: nächster Termin *nach* heute |
| `buildUpcoming()` | 90-Tage-Vorschau (nur lesend) | |
| `todayInTimeZone()` | „heute“ in Europe/Berlin | wichtig, weil Docker-Container meist UTC laufen |

**Kurze Monate:** Eine Regel „am 31.“ bucht im Februar am 28. (bzw. 29.) und im März wieder am 31. – weil immer vom gespeicherten `day_of_month` aus gerechnet wird, nicht vom letzten Termin.

**Pausieren:** Termine während einer Pause werden übersprungen, nicht beim Fortsetzen nachgebucht. Dafür sorgt `firstDueAfter()`.

**Bearbeiten:** Vor einer Änderung wird alles abgerechnet, was nach den *alten* Bedingungen fällig war. Ändert sich der Zeitplan (Intervall, Tag, Start), wird `next_due` neu berechnet – wieder ohne Nachbuchungen.

---

## 9. Sicherheit

| Maßnahme | Wo | Wogegen |
|----------|-----|---------|
| Eingabeprüfung für jedes Feld | `src/validation.js`, Routen | kaputte oder manipulierte Daten |
| SQL nur mit Platzhaltern (`?`) | überall | SQL-Injection |
| `html`-Template escaped alle Werte | `public/js/utils.js` | Cross-Site-Scripting (XSS) |
| Content-Security-Policy: nur Skripte vom eigenen Server | `src/security.js` | eingeschleuste Skripte |
| `X-Frame-Options: DENY` | `src/security.js` | Einbetten in fremde Seiten (Clickjacking) |
| Fehlerdetails nur im Server-Log | Fehler-Handler | Informationslecks |
| CSV-Zellen entschärft | `transactions.js` | Formel-Injection in Excel |
| Container läuft als Benutzer `node`, nicht als root | `Dockerfile` | Schaden bei einer Lücke begrenzen |
| Schreibende Anfragen nur als JSON und von der eigenen Adresse (`csrfGuard`) | `src/security.js` | fremde Webseiten, die im Hintergrund Buchungen auslösen (CSRF) |
| Optional: Basic Auth mit zeitkonstantem Vergleich | `src/security.js` | Fremdzugriff im LAN, Timing-Angriffe |

**Was die App bewusst nicht hat:** Benutzerkonten, HTTPS, Rate-Limiting. Sie ist für das private Heimnetz gebaut. Für Zugriff von außen: VPN (WireGuard/Tailscale) oder ein Reverse-Proxy mit HTTPS und Anmeldung davor – siehe [INSTALLATION.md](INSTALLATION.md#zugriff-von-unterwegs).

---

## 10. Tests

```bash
npm test
```

Node bringt einen eigenen Testläufer mit (`node --test`), es wird nichts zusätzlich installiert.

- **`test/recurrence.test.js`** prüft die Kalenderlogik: Schaltjahre, 31. im Februar, Pausieren, Vorschau.
- **`test/api.test.js`** startet für jeden Test eine echte App mit In-Memory-Datenbank und fester Uhrzeit und spricht sie per HTTP an: Monatsbilanz, Fehlermeldungen, Spartöpfe, Fixkosten ohne Doppelbuchungen, Vorschläge, Pause, Backup-Rundreise, Login.

Ein Test hat immer die Form:

```js
test('Beschreibung, was passieren soll', async (t) => {
  const api = await startApp({ today: '2026-11-15' });   // Uhr auf ein festes Datum
  t.after(api.close);
  // ... Aktionen ...
  assert.equal(tatsächlich, erwartet);
});
```

Bei GitHub laufen die Tests automatisch bei jedem Push (`.github/workflows/ci.yml`).

---

## 11. Typische Erweiterungen (Kochrezepte)

### Eine neue Kategorie

1. `src/categories.js` – Namen in `income` oder `expense` eintragen.
2. `public/js/utils.js` – in `CATEGORY_ICONS` ein Emoji ergänzen (optional).
3. Server neu starten (`docker compose up -d --build`).

### Eine neue Spalte in der Datenbank

Beispiel: Buchungen sollen eine Zahlungsart bekommen.

1. In `src/db.js` am Ende von `MIGRATIONS` anhängen:

   ```js
   {
     version: 4,
     name: 'transaction-payment-method',
     up(db) {
       if (!columnsOf(db, 'transactions').includes('payment_method')) {
         db.exec("ALTER TABLE transactions ADD COLUMN payment_method TEXT NOT NULL DEFAULT ''");
       }
     }
   }
   ```

2. In `src/routes/transactions.js` das Feld lesen, prüfen und beim INSERT mitspeichern.
3. In `src/routes/backup.js` die Spalte in `TABLES` bei `transactions` ergänzen (mit Standardwert in `defaults`, damit alte Backups weiter funktionieren).
4. Im Frontend: Feld in `index.html` ins Formular, in `transactions.js` mitsenden und anzeigen.
5. Einen Test in `test/api.test.js` schreiben.

**Niemals** `BASE_SCHEMA` oder eine bestehende Migration ändern – bestehende Datenbanken würden die Änderung nie bekommen.

### Einen neuen API-Endpunkt

1. Im passenden Modul unter `src/routes/` eine Route ergänzen (Muster siehe [Abschnitt 6](#srcroutesjs--die-api)).
2. Neues Themengebiet? Neue Datei anlegen und in `src/create-app.js` mit `app.use('/api/…', neueRoutes(ctx))` einhängen.
3. In [API.md](API.md) dokumentieren, Test schreiben.

### Das App-Icon ändern

Die Vorlage ist `public/icons/icon-source.svg` (1024 × 1024, ohne abgerundete Ecken – das macht iOS selbst). Nach einer Änderung die PNGs neu erzeugen, z. B. mit `rsvg-convert` (Paket `librsvg2-bin`):

```bash
cd public/icons
rsvg-convert -w 180 -h 180 icon-source.svg -o apple-touch-icon.png
rsvg-convert -w 192 -h 192 icon.svg -o icon-192.png
rsvg-convert -w 512 -h 512 icon.svg -o icon-512.png
```

`icon.svg` ist dieselbe Grafik mit abgerundeten Ecken (Browser-Tab, Kopfzeile). Auf dem iPhone das Icon vom Home-Bildschirm löschen und neu hinzufügen, damit iOS das neue Bild übernimmt.

### Einen neuen Bereich in der Oberfläche

1. In `index.html` eine `<section id="…" class="section order-N">` in die passende Spalte setzen.
2. `public/js/neu.js` mit `setupNeu()` und `renderNeu()` anlegen.
3. In `main.js` importieren, `setupNeu()` in `init()` und `renderNeu()` in `load()` aufrufen.

### Wiederkehrende Einnahmen (Idee)

Regeln buchen derzeit nur Ausgaben. Für Gehalt o. Ä. bräuchte `recurring_rules` eine Spalte `kind` (Migration), `services/recurring.js` müsste sie beim INSERT verwenden, und der Regel-Dialog bräuchte einen Umschalter Ausgabe/Einnahme.

---

### Die Browser-Demo (`demo/`)

`npm run build:demo` bündelt mit [esbuild](https://esbuild.github.io) den Frontend-Code **und** die Server-Module aus `src/` in eine einzige HTML-Datei. Drei kleine Nachbauten in `demo/shims/` machen das möglich: `better-sqlite3.js` bildet die Datenbank-API auf [sql.js](https://sql.js.org) (SQLite als WebAssembly) ab, `express.js` stellt einen Mini-Router bereit, und `node.js` ersetzt `fs`, `path` und `crypto`. `demo/entry.js` leitet `fetch('/api/…')` an diesen „Server im Browser“ um. Ändert sich eine Route in `src/`, ist die Änderung nach dem nächsten Build automatisch auch in der Demo.

## 12. Glossar

| Begriff | Bedeutung |
|---------|-----------|
| **API** | Die Liste der Adressen (`/api/...`), über die Frontend und Backend Daten austauschen |
| **Endpunkt / Route** | Eine einzelne API-Adresse plus Methode, z. B. `POST /api/transactions` |
| **GET / POST / PATCH / DELETE** | HTTP-Methoden: lesen / anlegen / ändern / löschen |
| **JSON** | Textformat für Daten: `{"amount": 12.5}` |
| **Express** | Node.js-Framework, das Anfragen an die passende Funktion weiterleitet |
| **Middleware** | Funktion, die jede Anfrage auf dem Weg zur Route durchläuft (Login, JSON lesen …) |
| **Router** | Sammlung von Routen unter einem gemeinsamen Pfad |
| **Statuscode** | 200 OK, 201 angelegt, 204 ohne Inhalt, 400 falsche Eingabe, 401 Login nötig, 404 nicht gefunden, 409 Konflikt, 500 Serverfehler |
| **Transaktion (DB)** | Mehrere Datenbankänderungen, die nur gemeinsam gelingen oder gemeinsam scheitern |
| **Migration** | Nummerierte Änderung am Datenbankschema, die genau einmal läuft |
| **Fremdschlüssel** | Spalte, die auf eine Zeile in einer anderen Tabelle zeigen muss |
| **ES-Modul** | JavaScript-Datei mit `import`/`export` |
| **DOM** | Die Baumstruktur der Seite im Browser, die JavaScript verändern kann |
| **Escapen** | Sonderzeichen so umwandeln, dass sie als Text statt als Code gelten |
| **CSP** | Content-Security-Policy – Regel, welche Quellen der Browser laden darf |
| **PWA** | Webseite, die sich wie eine App auf den Home-Bildschirm legen lässt |
| **WAL** | Write-Ahead-Log, ein robusterer Schreibmodus von SQLite (daher die Dateien `-wal` und `-shm`) |
