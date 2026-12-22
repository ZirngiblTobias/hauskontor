# Hauskontor

**Dein Haushaltsbuch auf dem eigenen Server.** Hauskontor ist ein schlankes, selbst gehostetes Haushaltsbuch für den privaten Gebrauch. Läuft auf deinem eigenen Server (z. B. Ubuntu mit Docker), fühlt sich auf dem iPhone wie eine App an und speichert alles in einer einzigen SQLite-Datei – ohne Cloud, ohne Tracking, ohne Konto bei irgendwem.

<p align="center">
  <img src="docs/screenshots/iphone-hell.png" alt="Hauskontor auf dem iPhone, helles Design" width="280">
  &nbsp;&nbsp;
  <img src="docs/screenshots/iphone-dunkel.png" alt="Hauskontor auf dem iPhone, dunkles Design" width="280">
</p>

## Funktionen

- **Monatsübersicht** – Einnahmen, Ausgaben, Gespartes und verfügbarer Überschuss auf einen Blick, mit Sparquote und „Ausgaben nach Kategorie“
- **Buchungen** – schnell erfassen, nach Tag gruppiert, durchsuchen, filtern und als CSV für Excel exportieren
- **Budgets** – Monatslimit pro Kategorie mit Warnfarbe ab 85 % und bei Überschreitung
- **Fixkosten** – wiederkehrende Ausgaben (wöchentlich, monatlich, vierteljährlich, jährlich), automatisch gebucht oder als Vorschlag zum Bestätigen, inkl. 90-Tage-Vorschau
- **Spartöpfe** – virtuelle Unterkonten (Urlaub, Notgroschen …) mit Einzahlungen, Entnahmen und Umbuchungen
- **Sparziele** – einfache Fortschrittsbalken für größere Ziele
- **Backup** – kompletter JSON-Export und -Import mit einem Fingertipp
- **iPhone-tauglich** – Safe Areas, Home-Bildschirm-Icon, Hell-/Dunkelmodus (folgt dem System)
- **Optionaler Passwortschutz** per HTTP Basic Auth

## Schnellstart mit Docker

Voraussetzung: ein Linux-Server mit [Docker Engine und Compose-Plugin](https://docs.docker.com/engine/install/ubuntu/).

```bash
git clone https://github.com/ZirngiblTobias/hauskontor.git
cd hauskontor
cp .env.example .env      # optional anpassen (IP, Port, Passwort)
docker compose up -d --build
```

Dann im Browser bzw. in Safari auf dem iPhone öffnen: `http://SERVER-IP:3000`

Auf dem iPhone: **Teilen → Zum Home-Bildschirm**, dann startet Hauskontor wie eine App.

Ausführliche Anleitung inkl. Firewall, Updates und Backups: **[docs/INSTALLATION.md](docs/INSTALLATION.md)**

## Ohne Docker (Entwicklung)

```bash
npm install
npm run dev      # startet mit automatischem Neustart bei Codeänderungen
npm test         # führt alle Tests aus
```

Benötigt Node.js 22 oder neuer. Die Datenbank landet in `./data/household.db`.

### Browser-Demo ohne Server

```bash
npm run build:demo   # erzeugt demo/dist/index.html
```

Eine einzige HTML-Datei, in der der echte Server-Code samt SQLite (als WebAssembly über [sql.js](https://sql.js.org)) im Browser läuft – mit Beispieldaten, gespeichert im localStorage. Ideal zum Ausprobieren oder für GitHub Pages. Export, Import und CSV sind in der Demo abgeschaltet.

## Konfiguration

Alle Einstellungen erfolgen über Umgebungsvariablen (bei Docker in der Datei `.env`):

| Variable        | Standard              | Bedeutung                                              |
|-----------------|-----------------------|--------------------------------------------------------|
| `APP_PORT`      | `3000`                | Port auf dem Server (nur Docker)                       |
| `BIND_IP`       | `0.0.0.0`             | Netzwerkschnittstelle, z. B. die LAN-IP (nur Docker)   |
| `APP_TIMEZONE`  | `Europe/Berlin`       | Zeitzone für „heute“ und Fälligkeiten                  |
| `AUTH_USER`     | leer                  | Benutzername für den optionalen Login                  |
| `AUTH_PASSWORD` | leer                  | Passwort – Login ist aktiv, wenn beide gesetzt sind    |
| `PORT` / `HOST` | `3000` / `0.0.0.0`    | Port und Adresse des Node-Servers (ohne Docker)        |
| `DB_PATH`       | `./data/household.db` | Pfad zur SQLite-Datei                                  |

## Sicherheit

Hauskontor ist für das **private Heimnetz** gedacht. Bitte nicht per Portweiterleitung ins Internet stellen. Für den Zugriff von unterwegs eignet sich ein VPN wie [WireGuard](https://www.wireguard.com/) oder [Tailscale](https://tailscale.com/). Der optionale Passwortschutz ist eine zusätzliche Hürde, ersetzt aber kein VPN, weil die Verbindung im Heimnetz unverschlüsselt (HTTP) läuft. Backups enthalten private Finanzdaten.

## Dokumentation

| Dokument | Inhalt |
|----------|--------|
| [docs/INSTALLATION.md](docs/INSTALLATION.md) | Server einrichten, iPhone, Updates, Backups, Zugriff von unterwegs |
| [docs/CODE-ERKLAERT.md](docs/CODE-ERKLAERT.md) | Wie die App aufgebaut ist und wie der Code funktioniert – Datei für Datei |
| [docs/API.md](docs/API.md) | Alle HTTP-Endpunkte mit Beispielen |
| [docs/GITHUB-VEROEFFENTLICHEN.md](docs/GITHUB-VEROEFFENTLICHEN.md) | Schritt für Schritt das Projekt auf GitHub bringen |
| [CHANGELOG.md](CHANGELOG.md) | Was sich in welcher Version geändert hat |

## Technik

Node.js · Express 5 · SQLite (better-sqlite3) · Vanilla JavaScript (ES-Module, kein Build-Schritt) · Docker

<p align="center">
  <img src="docs/screenshots/desktop.png" alt="Hauskontor im Desktop-Browser" width="820">
</p>

## Entstehung

Idee, Konzept und Funktionsumfang stammen von mir, ebenso der Rahmen: eigener Server oder Programm, alle Daten lokal. Softwarearchitektur, Code, Tests, Texte und Grafiken sind nach meinen Vorgaben mit KI entstanden (Claude Opus 5.6, Vibe Coding). Der Code ist automatisch getestet, aber nicht vollständig von einem Menschen geprüft.

## Lizenz

[MIT](LICENSE). Icons von [Lucide](https://lucide.dev) (ISC), siehe [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
