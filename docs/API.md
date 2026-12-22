# API-Referenz

Alle Endpunkte liegen unter `/api`, sprechen JSON und antworten bei Fehlern mit

```json
{ "error": "Verständliche Meldung auf Deutsch" }
```

**Konventionen**

- Beträge in **Anfragen** sind Euro (`12.5` oder `"12,50"`), in **Antworten** immer ganze Cent (`1250`, Felder `…_cents`).
- Datumswerte sind Strings im Format `YYYY-MM-DD`, Monate `YYYY-MM`.
- Schreibende Anfragen (`POST`, `PATCH`, `DELETE`) brauchen **immer** `Content-Type: application/json`, auch ohne Inhalt. Kommt ein `Origin`-Header mit, muss er zur Server-Adresse passen. Das schützt vor fremden Webseiten (CSRF).
- Ist der Passwortschutz aktiv, braucht jede Anfrage außer `/api/health` einen `Authorization: Basic …`-Header.

| Status | Bedeutung |
|--------|-----------|
| 200 | OK |
| 201 | angelegt |
| 204 | erfolgreich, keine Antwortdaten |
| 400 | ungültige Eingabe |
| 401 | Anmeldung erforderlich |
| 404 | nicht gefunden |
| 403 | Anfrage von fremder Webseite abgelehnt |
| 409 | Konflikt (z. B. Spartopf hat noch Guthaben) |
| 415 | kein `Content-Type: application/json` bei schreibender Anfrage |
| 500 | Serverfehler (Details im Server-Log) |

---

## Allgemein

### `GET /api/health`
Healthcheck, immer ohne Login. → `{"ok": true}`

### `GET /api/categories`
```json
{ "income": ["Gehalt", "Kindergeld", "Sonstige Einnahmen"],
  "expense": ["Wohnen", "Lebensmittel", "…", "Sparen", "Sonstiges"] }
```

### `GET /api/summary?month=2026-12`
Alles für die Startseite. Ohne oder mit ungültigem `month` wird der aktuelle Monat verwendet. Verarbeitet vorher fällige Fixkosten.

```json
{
  "month": "2026-12",
  "today": "2026-12-03",
  "totals": { "income": 367500, "expenses": 147694, "savings": 93000, "remaining": 126806 },
  "byCategory": [{ "kind": "expense", "category": "Wohnen", "total": 118000 }],
  "transactions": [ { "id": 1, "kind": "income", "amount_cents": 342000, "category": "Gehalt", "description": "", "booked_on": "2026-12-01", "pot_id": null, "created_at": "…" } ],
  "budgets": [ { "id": 1, "category": "Lebensmittel", "amount_cents": 65000 } ],
  "goals": [ { "id": 1, "name": "Neues Fahrrad", "target_cents": 140000, "current_cents": 62000, "created_at": "…" } ],
  "pots": [ { "id": 1, "name": "Urlaub", "color": "#20b996", "target_cents": 250000, "balance_cents": 45000, "created_at": "…" } ],
  "movements": [ { "id": 7, "pot_id": 1, "pot_name": "Urlaub", "pot_color": "#20b996", "amount_cents": 5000, "movement_type": "Umbuchung", "description": "…", "booked_on": "2026-12-03", "transaction_id": null, "transfer_key": "transfer-…" } ]
}
```

`movements` enthält die letzten 30 Topf-Bewegungen (unabhängig vom Monat).

---

## Buchungen

### `POST /api/transactions`
```json
{ "kind": "expense", "amount": 12.5, "category": "Lebensmittel",
  "description": "Wocheneinkauf", "booked_on": "2026-12-03", "pot_id": null }
```
- `kind`: `income` oder `expense`
- `pot_id` (optional, nur bei Ausgaben): Bei Kategorie `Sparen` wird der Topf aufgefüllt, sonst wird die Ausgabe aus dem Topf bezahlt (Guthaben muss reichen).

→ `201` mit der angelegten Buchung.

### `DELETE /api/transactions/:id`
Löscht die Buchung und eine zugehörige Topf-Bewegung. → `204`

---

## Budgets

### `POST /api/budgets`
`{ "category": "Lebensmittel", "amount": 400 }` – legt an oder überschreibt das Budget dieser Kategorie. `Sparen` ist nicht erlaubt. → `201`

### `DELETE /api/budgets/:id`
→ `204`

---

## Sparziele

### `POST /api/goals`
`{ "name": "Notgroschen", "target": 5000 }` → `201` mit dem Sparziel

### `PATCH /api/goals/:id`
`{ "current": 1250 }` – setzt den aktuellen Stand. → `{"ok": true}`

### `DELETE /api/goals/:id`
→ `204`

---

## Spartöpfe

### `POST /api/pots`
`{ "name": "Urlaub", "color": "#20b996", "target": 2000 }` – `color` und `target` optional. → `201`

### `DELETE /api/pots/:id`
Nur bei Guthaben 0, sonst `409`. → `204`

### `POST /api/pots/:id/movements`
```json
{ "type": "Einzahlung", "amount": 100, "booked_on": "2026-12-03", "description": "Sparrate" }
```
`type`: `Einzahlung` oder `Entnahme`. Reine Umverteilung, ändert keine Einnahmen/Ausgaben. → `201`

### `POST /api/pot-transfers`
```json
{ "from_id": 1, "to_id": 2, "amount": 50, "booked_on": "2026-12-03", "description": "optional" }
```
Legt zwei Bewegungen mit gemeinsamem `transfer_key` an. → `{"ok": true}`

---

## Fixkosten (wiederkehrende Ausgaben)

### `GET /api/recurring`
Verarbeitet fällige Termine und liefert:
```json
{
  "rules": [ { "id": 1, "description": "Miete", "amount_cents": 95000, "category": "Wohnen",
               "interval": "monthly", "day_of_month": 3, "first_due": "2026-11-01",
               "next_due": "2027-01-03", "mode": "automatic", "status": "active" } ],
  "pending": [ { "id": 4, "rule_id": 2, "due_on": "2026-12-03", "description": "Strom", "amount_cents": 9600, "category": "Wohnen", "status": "pending" } ],
  "upcoming": [ { "rule_id": 1, "due_on": "2027-01-03", "description": "Miete", "amount_cents": 95000, "…": "…" } ],
  "forecastDays": 90,
  "forecastTotalCents": 285000,
  "today": "2026-12-03"
}
```

### `POST /api/recurring`
```json
{ "description": "Miete", "amount": 950, "category": "Wohnen",
  "interval": "monthly", "day_of_month": 3, "first_due": "2026-11-01", "mode": "automatic" }
```
- `interval`: `weekly`, `monthly`, `quarterly`, `yearly`
- `day_of_month`: 1–31 (bei `weekly` ohne Bedeutung)
- `first_due`: bei `weekly` der erste Termin, sonst zählt nur der Monat. Liegt er weiter als einen Monat zurück, wird beim Anlegen erst ab dem Vormonat gebucht (keine Massen-Nachbuchung).
- `mode`: `automatic` (bucht selbst) oder `suggest` (Vorschlag zum Bestätigen)

→ `201` mit der Regel.

### `PATCH /api/recurring/:id`
Entweder Statuswechsel …
```json
{ "action": "pause" }      // oder "resume", "end"
```
… oder Felder ändern (alle optional, gleiche Namen wie beim Anlegen):
```json
{ "amount": 980 }
```

### `POST /api/recurring/:ruleId/occurrences/:occurrenceId/book`
Bucht einen offenen Vorschlag als Ausgabe. → `{"ok": true, "transaction_id": 42}`, bei bereits verarbeitetem Vorschlag `404`.

### `POST /api/recurring/:ruleId/occurrences/:occurrenceId/skip`
Verwirft einen offenen Vorschlag. → `{"ok": true}`

---

## Backup

### `GET /api/backup`
Lädt alle Daten als Datei `hauskontor-backup-JJJJ-MM-TT.json`:
```json
{ "app": "hauskontor", "schemaVersion": 3, "exportedAt": "…",
  "savings_pots": [], "transactions": [], "budgets": [], "savings_goals": [],
  "recurring_rules": [], "recurring_occurrences": [], "pot_movements": [] }
```

### `POST /api/restore`
Body: der Inhalt einer Backup-Datei (max. 25 MB). **Ersetzt alle vorhandenen Daten.** `transactions`, `budgets` und `savings_goals` sind Pflicht, alle anderen Listen optional (ältere Backups). Bei einem Fehler wird nichts verändert. → `{"ok": true}`

---

## Beispiele mit curl

```bash
# Monatsübersicht
curl http://localhost:3000/api/summary?month=2026-12

# Ausgabe buchen
curl -X POST http://localhost:3000/api/transactions \
  -H 'Content-Type: application/json' \
  -d '{"kind":"expense","amount":"12,50","category":"Lebensmittel","booked_on":"2026-12-03"}'

# Mit Passwortschutz
curl -u tobi:passwort http://localhost:3000/api/summary
```
