'use strict';

/**
 * Baut die Express-Anwendung zusammen.
 *
 * Als Funktion statt als globaler Code, damit die Tests eine eigene App mit
 * In-Memory-Datenbank und fester Uhrzeit erzeugen können.
 *
 * Reihenfolge der Middleware (jede Anfrage läuft von oben nach unten):
 *   1. Sicherheitsheader
 *   2. optional Basic Auth
 *   3. /api/health
 *   4. Backup-Routen (eigener, größerer JSON-Parser)
 *   5. JSON-Parser für alle übrigen API-Routen
 *   6. API-Routen
 *   7. statische Dateien aus public/
 *   8. Fallback: index.html
 *   9. zentraler Fehler-Handler
 */

const path = require('node:path');
const express = require('express');
const { openDatabase } = require('./db');
const { todayInTimeZone } = require('./recurrence');
const { createRecurringService } = require('./services/recurring');
const { securityHeaders, basicAuth, csrfGuard } = require('./security');
const { HttpError } = require('./validation');

const summaryRoutes = require('./routes/summary');
const transactionRoutes = require('./routes/transactions');
const recurringRoutes = require('./routes/recurring');
const backupRoutes = require('./routes/backup');
const { budgetRoutes, goalRoutes } = require('./routes/budgets-goals');
const { potRoutes, transferRoutes } = require('./routes/pots');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

/**
 * @param {object}   options
 * @param {string}   options.dbPath     Pfad zur SQLite-Datei oder ':memory:'
 * @param {string}   [options.timeZone] z. B. 'Europe/Berlin'
 * @param {Function} [options.now]      liefert die aktuelle Zeit (für Tests austauschbar)
 * @param {object}   [options.auth]     { user, password } aktiviert Basic Auth
 */
function createApp({ dbPath, timeZone = 'Europe/Berlin', now = () => new Date(), auth = null }) {
  const db = openDatabase(dbPath);
  const recurring = createRecurringService(db);
  const today = () => todayInTimeZone(timeZone, now());
  const ctx = { db, today, recurring };

  const app = express();
  app.disable('x-powered-by');

  app.use(securityHeaders());
  if (auth && auth.user && auth.password) app.use(basicAuth(auth));

  // API-Antworten nie zwischenspeichern – es sind immer Live-Daten.
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api', csrfGuard());
  app.use('/api', backupRoutes(ctx));
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', summaryRoutes(ctx));
  app.use('/api/transactions', transactionRoutes(ctx));
  app.use('/api/budgets', budgetRoutes(ctx));
  app.use('/api/goals', goalRoutes(ctx));
  app.use('/api/pots', potRoutes(ctx));
  app.use('/api/pot-transfers', transferRoutes(ctx));
  app.use('/api/recurring', recurringRoutes(ctx));

  // Unbekannte API-Pfade bekommen JSON statt der HTML-Seite.
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Unbekannter API-Endpunkt.')));

  app.use(express.static(PUBLIC_DIR, { index: 'index.html' }));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));

  // Zentraler Fehler-Handler: jede geworfene Exception landet hier.
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    let status = err.status || err.statusCode || 500;
    let message = err.message;
    if (err.type === 'entity.parse.failed') message = 'Ungültige JSON-Daten.';
    if (err.type === 'entity.too.large') message = 'Die Daten sind zu groß.';
    if (status >= 500) {
      console.error(err);
      status = 500;
      message = 'Interner Serverfehler. Details stehen im Server-Log.';
    }
    res.status(status).json({ error: message });
  });

  return { app, db, recurring, today };
}

module.exports = { createApp };
