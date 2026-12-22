'use strict';

/**
 * GET  /api/backup   – alle Daten als JSON-Datei herunterladen
 * POST /api/restore  – JSON-Backup einspielen (ERSETZT alle vorhandenen Daten)
 *
 * Das Backup-Format ist abwärtskompatibel: Backups aus älteren Versionen ohne
 * Spartöpfe oder wiederkehrende Regeln lassen sich weiterhin einspielen.
 */

const express = require('express');
const { SCHEMA_VERSION } = require('../db');
const { badRequest } = require('../validation');

/**
 * Pro Tabelle: welche Spalten exportiert/importiert werden und welche
 * Standardwerte fehlende Felder bekommen. Die Reihenfolge der Tabellen ist
 * wichtig, weil Fremdschlüssel auf bereits vorhandene Zeilen zeigen müssen.
 */
const TABLES = [
  { name: 'savings_pots', columns: ['id', 'name', 'color', 'target_cents', 'created_at'], defaults: { color: '#54d8b2', target_cents: 0 } },
  { name: 'transactions', columns: ['id', 'kind', 'amount_cents', 'category', 'description', 'booked_on', 'pot_id', 'created_at'], defaults: { description: '', pot_id: null } },
  { name: 'budgets', columns: ['id', 'category', 'amount_cents'], defaults: {} },
  { name: 'savings_goals', columns: ['id', 'name', 'target_cents', 'current_cents', 'created_at'], defaults: { current_cents: 0 } },
  { name: 'recurring_rules', columns: ['id', 'description', 'amount_cents', 'category', 'interval', 'day_of_month', 'first_due', 'next_due', 'mode', 'status', 'created_at'], defaults: {} },
  { name: 'recurring_occurrences', columns: ['id', 'rule_id', 'due_on', 'transaction_id', 'status', 'description', 'amount_cents', 'category'], defaults: { transaction_id: null, description: null, amount_cents: null, category: null } },
  { name: 'pot_movements', columns: ['id', 'pot_id', 'amount_cents', 'movement_type', 'description', 'booked_on', 'transaction_id', 'transfer_key', 'created_at'], defaults: { description: '', transaction_id: null, transfer_key: null } }
];

const REQUIRED_TABLES = ['transactions', 'budgets', 'savings_goals'];

module.exports = function backupRoutes({ db }) {
  const router = express.Router();

  // Backups können größer als normale Anfragen sein -> eigenes, höheres Limit.
  const largeJson = express.json({ limit: '25mb' });

  router.get('/backup', (_req, res) => {
    const payload = { app: 'hauskontor', schemaVersion: SCHEMA_VERSION, exportedAt: new Date().toISOString() };
    for (const table of TABLES) payload[table.name] = db.prepare(`SELECT * FROM ${table.name} ORDER BY id`).all();
    const date = payload.exportedAt.slice(0, 10);
    res.setHeader('Content-Disposition', `attachment; filename="hauskontor-backup-${date}.json"`);
    res.json(payload);
  });

  router.post('/restore', largeJson, (req, res) => {
    const data = req.body || {};
    if (!REQUIRED_TABLES.every((name) => Array.isArray(data[name]))) {
      throw badRequest('Die Backup-Datei hat nicht das erwartete Format.');
    }
    // Ältere Backups haben kein "app"-Feld – das ist in Ordnung, ein fremdes nicht.
    if (data.app !== undefined && data.app !== 'hauskontor' && data.app !== 'haushaltsbuch') {
      throw badRequest('Das ist kein Hauskontor-Backup.');
    }
    if (Number(data.schemaVersion) > SCHEMA_VERSION) {
      throw badRequest('Das Backup stammt aus einer neueren Version. Bitte zuerst Hauskontor aktualisieren.');
    }

    const restore = db.transaction(() => {
      // In umgekehrter Reihenfolge löschen, damit keine Fremdschlüssel verletzt werden.
      for (const table of [...TABLES].reverse()) db.prepare(`DELETE FROM ${table.name}`).run();

      for (const table of TABLES) {
        const rows = Array.isArray(data[table.name]) ? data[table.name] : [];
        // created_at nur übernehmen, wenn vorhanden – sonst setzt SQLite den Standardwert.
        for (const row of rows) {
          const cols = table.columns.filter((c) => c !== 'created_at' || row.created_at);
          const values = {};
          for (const c of cols) values[c] = row[c] ?? table.defaults[c] ?? null;
          const sql = `INSERT INTO ${table.name}(${cols.join(', ')}) VALUES (${cols.map((c) => `@${c}`).join(', ')})`;
          db.prepare(sql).run(values);
        }
      }
    });

    try {
      restore();
    } catch (err) {
      throw badRequest(`Backup konnte nicht eingespielt werden: ${err.message}`);
    }
    res.json({ ok: true });
  });

  return router;
};
