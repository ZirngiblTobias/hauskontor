'use strict';

/**
 * Einstiegspunkt: `npm start` bzw. `node server.js`.
 *
 * Liest die Konfiguration aus Umgebungsvariablen, startet den HTTP-Server und
 * verarbeitet wiederkehrende Regeln beim Start sowie einmal pro Stunde.
 */

const path = require('node:path');
const { createApp } = require('./src/create-app');

const config = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  dbPath: process.env.DB_PATH || path.join(__dirname, 'data', 'household.db'),
  timeZone: process.env.APP_TIMEZONE || 'Europe/Berlin',
  auth: { user: process.env.AUTH_USER || '', password: process.env.AUTH_PASSWORD || '' }
};

const { app, db, recurring, today } = createApp(config);

function runRecurring() {
  try {
    recurring.processRecurring(today());
  } catch (err) {
    console.error('Fehler beim Verarbeiten wiederkehrender Regeln:', err);
  }
}

runRecurring();
const timer = setInterval(runRecurring, 60 * 60 * 1000);

const server = app.listen(config.port, config.host, () => {
  const authInfo = config.auth.user && config.auth.password ? 'Anmeldung aktiv' : 'ohne Anmeldung';
  console.log(`Hauskontor läuft auf http://${config.host}:${config.port} (${authInfo}, Zeitzone ${config.timeZone})`);
  console.log(`Datenbank: ${config.dbPath}`);
});

// Sauber herunterfahren, z. B. bei `docker compose stop` (SIGTERM) oder Strg+C (SIGINT).
function shutdown(signal) {
  console.log(`${signal} empfangen, fahre herunter …`);
  clearInterval(timer);
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
