# Installation und Betrieb

Diese Anleitung beschreibt den Betrieb auf einem Ubuntu-Server mit Docker. Andere Linux-Distributionen funktionieren genauso, solange Docker läuft.

## Inhalt

1. [Voraussetzungen](#voraussetzungen)
2. [Installation](#installation)
3. [Auf dem iPhone einrichten](#auf-dem-iphone-einrichten)
4. [Firewall](#firewall)
5. [Passwortschutz aktivieren](#passwortschutz-aktivieren)
6. [Umstieg von „Haushaltsbuch“](#umstieg-von-haushaltsbuch-version-02)
7. [Updates](#updates)
8. [Backups](#backups)
9. [Zugriff von unterwegs](#zugriff-von-unterwegs)
10. [Ohne Docker betreiben](#ohne-docker-betreiben)
11. [Fehlersuche](#fehlersuche)

## Voraussetzungen

- Ubuntu 22.04/24.04 (oder ähnlich) mit fester IP im Heimnetz
- Docker Engine und das Compose-Plugin

```bash
docker --version
docker compose version
```

Falls nicht vorhanden: [offizielle Anleitung für Ubuntu](https://docs.docker.com/engine/install/ubuntu/).

## Installation

```bash
# 1. Code holen (oder den Projektordner per scp/WinSCP auf den Server kopieren)
git clone https://github.com/ZirngiblTobias/hauskontor.git
cd hauskontor

# 2. Einstellungen anlegen
cp .env.example .env
nano .env
```

In der `.env` mindestens `BIND_IP` auf die LAN-IP des Servers setzen (z. B. `192.168.178.50`). Dann lauscht der Dienst nur im Heimnetz und nicht auf anderen Schnittstellen (z. B. Docker- oder VPN-Netzen).

```bash
# 3. Bauen und starten
docker compose up -d --build

# 4. Prüfen
docker compose ps                       # Status sollte "healthy" werden
docker compose logs -f hauskontor    # Log ansehen (Strg+C beendet nur die Anzeige)
curl http://192.168.178.50:3000/api/health
# → {"ok":true}
```

Danach im Browser `http://SERVER-IP:3000` öffnen, eine Testbuchung anlegen, die Seite neu laden und prüfen, dass die Buchung noch da ist.

### Wo liegen die Daten?

Im Docker-Volume `hauskontor_data` (Name einstellbar über `DATA_VOLUME` in der `.env`), im Container unter `/data/household.db`. Neustarts, Updates und neue Images löschen das Volume **nicht**.

```bash
docker volume ls                 # Volume-Namen anzeigen
docker volume inspect hauskontor_data
```

## Auf dem iPhone einrichten

1. iPhone und Server müssen im selben Netz sein (oder per VPN verbunden).
2. Safari öffnen, `http://SERVER-IP:3000` aufrufen.
3. **Teilen** (Quadrat mit Pfeil) → **Zum Home-Bildschirm** → **Hinzufügen**.

Hauskontor startet dann im Vollbild mit eigenem Icon. Hell-/Dunkelmodus folgt automatisch der iPhone-Einstellung, lässt sich aber oben rechts umschalten.

## Firewall

Mit `ufw` den Port nur für das eigene Netz freigeben. **Beispiel** – das Netz an dein LAN anpassen:

```bash
sudo ufw allow from 192.168.178.0/24 to any port 3000 proto tcp
sudo ufw status
```

> **Achtung, Docker-Eigenheit:** Docker trägt veröffentlichte Ports direkt in iptables ein und umgeht dabei `ufw`-Regeln. Deshalb ist `BIND_IP` in der `.env` wichtig – das begrenzt den Port zuverlässig auf eine Schnittstelle.

## Passwortschutz aktivieren

In der `.env`:

```env
AUTH_USER=tobi
AUTH_PASSWORD=ein-langes-zufaelliges-passwort
```

```bash
docker compose up -d
```

Der Browser fragt dann einmal nach Benutzer und Passwort (HTTP Basic Auth). Der Healthcheck `/api/health` bleibt ohne Login erreichbar.

Hinweis: Im Heimnetz läuft die Verbindung über HTTP, das Passwort wird also nicht verschlüsselt übertragen. Es schützt vor neugierigen Mitbewohnern und Geräten im WLAN, ersetzt aber kein VPN oder HTTPS.

## Umstieg von „Haushaltsbuch“ (Version 0.2)

Hauskontor hieß früher „Haushaltsbuch“. Deine Datenbank ist voll kompatibel und wird beim ersten Start automatisch aktualisiert. Nur der Name des Docker-Volumes hat sich geändert. So nimmst du deine Daten mit:

```bash
# 1. In der alten App ein Backup herunterladen (zur Sicherheit)
# 2. Alten Container stoppen – das Volume bleibt erhalten
cd ~/haushaltsbuch && docker compose down        # ohne -v!
docker volume ls                                 # Name merken, meist haushaltsbuch_household_data

# 3. Neues Projekt auspacken bzw. klonen, .env anlegen
cd ~/hauskontor && cp .env.example .env
nano .env                                        # DATA_VOLUME=haushaltsbuch_household_data eintragen

# 4. Starten
docker compose up -d --build
```

Docker meldet dabei eventuell, dass das Volume „für ein anderes Projekt erstellt“ wurde. Das ist nur ein Hinweis, die Daten werden trotzdem verwendet.

Alternativ: Hauskontor frisch starten und in der App unter *Import* das Backup aus Schritt 1 einspielen. Alte Backups funktionieren weiterhin.

## Updates

```bash
cd hauskontor
# 1. Vorher ein Backup in der App herunterladen (Pfeil oben rechts)
# 2. Neuen Code holen
git pull
# 3. Neu bauen und starten
docker compose up -d --build
```

Datenbank-Änderungen (Migrationen) laufen beim Start automatisch. Das alte Image kannst du danach mit `docker image prune` aufräumen.

> **Niemals `docker compose down -v`** ausführen, wenn die Daten erhalten bleiben sollen. Das `-v` löscht das Volume mit der Datenbank.

## Backups

### In der App (empfohlen)

Pfeil-Symbol oben rechts oder *Export* unten auf der Seite → lädt `hauskontor-backup-JJJJ-MM-TT.json` herunter. *Import* spielt so eine Datei wieder ein und **ersetzt dabei alle Daten**.

### Automatisch auf dem Server

Die Datenbankdatei einfach im laufenden Betrieb zu kopieren, kann eine inkonsistente Kopie ergeben. Einfacher und zuverlässig ist der JSON-Export per `curl`, z. B. täglich per Cron:

```bash
mkdir -p ~/backups/hauskontor
crontab -e
```

```cron
# Täglich um 3:15 Uhr ein JSON-Backup ziehen und Backups älter als 60 Tage löschen
15 3 * * * curl -fsS http://192.168.178.50:3000/api/backup -o ~/backups/hauskontor/backup-$(date +\%F).json && find ~/backups/hauskontor -name '*.json' -mtime +60 -delete
```

Mit aktivem Passwortschutz `-u benutzer:passwort` bei `curl` ergänzen (oder besser eine `~/.netrc` verwenden).

### Volume komplett sichern

```bash
docker compose stop
docker run --rm -v hauskontor_data:/data -v "$PWD":/backup alpine \
  tar -czf /backup/hauskontor-daten-$(date +%F).tar.gz -C /data .
docker compose start
```

Backups enthalten deine kompletten Finanzdaten – entsprechend sicher aufbewahren und nicht ins Git-Repository legen (die `.gitignore` schließt sie bereits aus).

## Zugriff von unterwegs

Bitte **keine Portweiterleitung** am Router einrichten. Stattdessen:

- **Tailscale** – am einfachsten: auf Server und iPhone installieren, dann ist der Server unter seiner Tailscale-IP erreichbar. Optional mit `tailscale serve` sogar per HTTPS.
- **WireGuard** – z. B. direkt auf der FritzBox („VPN (WireGuard)“) einrichten und das iPhone verbinden.
- **Reverse-Proxy mit HTTPS** (Caddy, Nginx Proxy Manager, Traefik) – nur mit vorgeschalteter Anmeldung und nur, wenn du weißt, was du tust.

Wenn du über Tailscale zugreifst, `BIND_IP` auf `0.0.0.0` lassen oder auf die Tailscale-IP setzen.

## Ohne Docker betreiben

```bash
# Node.js 22 installieren, z. B. über NodeSource oder nvm
npm ci --omit=dev
PORT=3000 DB_PATH=/var/lib/hauskontor/household.db node server.js
```

Als Dienst mit systemd (`/etc/systemd/system/hauskontor.service`):

```ini
[Unit]
Description=Hauskontor
After=network.target

[Service]
WorkingDirectory=/opt/hauskontor
ExecStart=/usr/bin/node server.js
Environment=PORT=3000 HOST=192.168.178.50 DB_PATH=/var/lib/hauskontor/household.db APP_TIMEZONE=Europe/Berlin
User=hauskontor
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now hauskontor
```

## Fehlersuche

| Problem | Lösung |
|---------|--------|
| Seite lädt nicht | `docker compose ps` – läuft der Container? `docker compose logs hauskontor` auf Fehler prüfen |
| „Keine Verbindung zum Server“ in der App | Server erreichbar? `curl http://SERVER-IP:3000/api/health` |
| Nur vom Server selbst erreichbar | `BIND_IP` in `.env` prüfen, Firewall prüfen |
| Fixkosten wurden nicht gebucht | Zeitzone (`APP_TIMEZONE`) prüfen; gebucht wird ab dem Fälligkeitstag beim nächsten Öffnen oder spätestens nach einer Stunde |
| Build schlägt bei `better-sqlite3` fehl | Seltene CPU-Architektur – das Dockerfile installiert Compiler, also meist ein Netzwerkproblem beim Download; Build erneut starten |
| iPhone zeigt alte Version | App vom Home-Bildschirm einmal komplett schließen (nach oben wischen) und neu öffnen |
| Daten nach Update weg | Wurde `down -v` ausgeführt? Sonst `DATA_VOLUME` in der `.env` prüfen und mit `docker volume ls` das richtige Volume suchen |
