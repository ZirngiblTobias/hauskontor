# Changelog

Alle wichtigen Änderungen an diesem Projekt. Format angelehnt an [Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionen nach [Semantic Versioning](https://semver.org/lang/de/).

## [0.3.2] – 2026-12-05

### Sicherheit
- Schutz gegen Anfragen fremder Webseiten (CSRF): Schreibende Anfragen müssen JSON senden und von der eigenen Adresse kommen. Vorher konnte eine fremde Seite, die man im selben Netz öffnet, offene Fixkosten-Vorschläge buchen oder überspringen lassen – auch mit aktivem Passwortschutz, weil der Browser das gespeicherte Passwort mitschickt.

## [0.3.1] – 2026-12-05

### Geändert
- Gemeinsamer Hausstil mit Nestwerk, Schatzkarte, Rapport und Bounty: farbige App-Zeile mit großem Titel, Karten ohne Rahmen, schwebende Tab-Leiste
- Fixkosten mit Startmonat weit in der Vergangenheit („Miete seit 2020“) buchen beim Anlegen höchstens ab dem Vormonat nach statt Jahre rückwirkend

### Behoben
- „1.234“ wurde vom Server als 1,23 € gelesen (Tausenderpunkt), „0.500“ in der Oberfläche als 500 €
- Rundung: 1,005 € ergab 1,00 € statt 1,01 €
- Das Löschen einer Sparbuchung, deren Geld schon ausgegeben war, trieb den Spartopf ins Minus – jetzt mit verständlicher Meldung verhindert
- Backups anderer Apps oder aus neueren Versionen werden abgelehnt
- Lange Namen (Kategorien, Ziele, Fixkosten) und sehr große Beträge liefen auf schmalen Bildschirmen über
- Farbauswahl im Spartopf-Dialog passte nicht auf das iPhone SE (320 px)

### Tests
- 11 neue Tests für Randfälle (Eingabeformate, Zeitzone um Mitternacht, Monatsgrenzen, Schaltjahr, Spartopf-Guthaben, Wiederherstellung, Basic Auth); insgesamt 27

## [0.3.0] – 2026-12-03

Große Überarbeitung von Code, Oberfläche und Dokumentation. Bestehende Datenbanken und Backups aus 0.2 funktionieren unverändert weiter.

### Neu
- Monatsnavigation mit Vor/Zurück-Pfeilen
- „Ausgaben nach Kategorie“ mit Balken und Prozentanteil
- Buchungsliste nach Tagen gruppiert mit Tagessumme
- Vorschläge wiederkehrender Ausgaben können jetzt auch übersprungen werden
- „Letzte Bewegungen“ der Spartöpfe
- Budgets warnen ab 85 % farblich
- Optionaler Passwortschutz (`AUTH_USER`/`AUTH_PASSWORD`)
- Fixkosten werden zusätzlich beim Start und stündlich verbucht, nicht nur beim Öffnen der App
- App-Icons für iPhone-Home-Bildschirm und PWA
- Dunkelmodus folgt standardmäßig der Systemeinstellung
- Toast-Meldungen statt Browser-Alerts
- App lädt beim Zurückkehren nach längerer Zeit automatisch neu
- API-Integrationstests, GitHub-Actions-Workflow
- Ausführliche Dokumentation in `docs/`
- Eigener Bestätigungsdialog statt der Browser-Rückfrage
- Browser-Demo ohne Server (`npm run build:demo`)
- Neuer Name: **Hauskontor** (vorher „Haushaltsbuch“)
- Eigenes App-Icon (Haus + aufgeschlagenes Buch + Euro-Münze)

### Geändert
- Backend in Module aufgeteilt (`src/`), Frontend in ES-Module (`public/js/`), CSS lesbar formatiert
- Express 4 → 5, better-sqlite3 11 → 12, Node.js ≥ 22
- Docker-Image als Multi-Stage-Build ohne Compiler im Laufzeit-Image, `npm ci` mit `package-lock.json`
- Fixkosten-Regeln werden über Tippen auf die Regel bearbeitet, pausiert oder beendet
- Betragsfelder verstehen deutsche Schreibweise („1.234,56“) und öffnen auf dem iPhone die Zahlentastatur
- Kategorie-Auswahl im Regel-Dialog enthält jetzt alle Ausgabenkategorien
- Backup-Dateiname enthält das Datum

### Behoben
- Buchung mit Spartopf und Topf-Bewegung werden jetzt atomar gespeichert
- Topf-Guthabenprüfung bei Entnahmen/Umbuchungen innerhalb der Transaktion
- Erfolgsmeldung im Buchungsformular blieb nach einem Fehler rot
- Unbekannte API-Pfade und kaputtes JSON liefern jetzt JSON-Fehler statt HTML
- Server fährt bei `docker compose stop` sauber herunter

### Sicherheit
- Content-Security-Policy und weitere Schutzheader
- Alle dynamischen Inhalte werden über ein escapendes HTML-Template erzeugt
- Interne Fehlerdetails gehen nur ins Server-Log

## [0.2.0]

- Spartöpfe, wiederkehrende Ausgaben mit 90-Tage-Vorschau, CSV-Export, Suche und Filter, versionierte Migrationen

## [0.1.0]

- Erste Version: Buchungen, Budgets, Sparziele, Backup
