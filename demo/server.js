'use strict';

/**
 * Der "Server" der Browser-Demo. Verwendet die echten Module aus src/
 * (Datenbankschema, Migrationen, Routen, Fixkosten-Logik) und beantwortet
 * Anfragen an /api/... direkt im Browser – ohne Netzwerk.
 */

const { openDatabase } = require('../src/db');
const { todayInTimeZone } = require('../src/recurrence');
const { createRecurringService } = require('../src/services/recurring');
const summaryRoutes = require('../src/routes/summary');
const transactionRoutes = require('../src/routes/transactions');
const recurringRoutes = require('../src/routes/recurring');
const backupRoutes = require('../src/routes/backup');
const { budgetRoutes, goalRoutes } = require('../src/routes/budgets-goals');
const { potRoutes, transferRoutes } = require('../src/routes/pots');

function createDemoServer() {
  const db = openDatabase(':memory:');
  const recurring = createRecurringService(db);
  const today = () => todayInTimeZone('Europe/Berlin', new Date());
  const ctx = { db, today, recurring };

  // gleiche Reihenfolge wie in src/create-app.js
  const mounts = [
    ['/api', backupRoutes(ctx)],
    ['/api', summaryRoutes(ctx)],
    ['/api/transactions', transactionRoutes(ctx)],
    ['/api/budgets', budgetRoutes(ctx)],
    ['/api/goals', goalRoutes(ctx)],
    ['/api/pots', potRoutes(ctx)],
    ['/api/pot-transfers', transferRoutes(ctx)],
    ['/api/recurring', recurringRoutes(ctx)]
  ];

  /** Beantwortet eine Anfrage. Gibt {status, body} zurück. */
  function handle(method, url, body) {
    const { pathname, searchParams } = new URL(url, 'http://demo.local');
    if (pathname === '/api/health') return { status: 200, body: { ok: true } };

    for (const [mount, router] of mounts) {
      if (pathname !== mount && !pathname.startsWith(`${mount}/`)) continue;
      const found = router.match(method, pathname.slice(mount.length) || '/');
      if (!found) continue;

      const req = { method, path: pathname, params: found.params, query: Object.fromEntries(searchParams), body, headers: {} };
      const res = {
        statusCode: 200,
        body: undefined,
        status(code) { this.statusCode = code; return this; },
        json(data) { this.body = data; return this; },
        end() { return this; },
        setHeader() { return this; }
      };
      try {
        for (const handler of found.handlers) {
          let nextCalled = false;
          handler(req, res, (err) => { if (err) throw err; nextCalled = true; });
          if (!nextCalled) break;
        }
        return { status: res.statusCode, body: res.body ?? null };
      } catch (err) {
        if (err.status && err.status < 500) return { status: err.status, body: { error: err.message } };
        console.error(err);
        return { status: 500, body: { error: 'Interner Fehler in der Demo.' } };
      }
    }
    return { status: 404, body: { error: 'Unbekannter API-Endpunkt.' } };
  }

  return { db, handle };
}

module.exports = { createDemoServer };
