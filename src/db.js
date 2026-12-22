'use strict';

/**
 * Datenbank: SQLite über better-sqlite3.
 *
 * - Die komplette Datenbank ist eine einzige Datei (Standard: data/household.db).
 * - better-sqlite3 arbeitet synchron. Das klingt altmodisch, ist für SQLite aber
 *   schneller und einfacher als asynchroner Code – es gibt kein "await".
 * - Das Schema unten legt Tabellen nur an, wenn sie fehlen. Spätere Änderungen
 *   laufen als nummerierte Migrationen, damit bestehende Datenbanken beim Update
 *   automatisch nachgezogen werden.
 */

const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

// Grundschema (Stand v0.1). NICHT nachträglich ändern – neue Spalten oder
// Indizes immer als neue Migration unten anhängen.
const BASE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK(kind IN ('income','expense')),
    amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
    category TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    booked_on TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS recurring_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    description TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
    category TEXT NOT NULL,
    interval TEXT NOT NULL DEFAULT 'monthly' CHECK(interval IN ('monthly','weekly','quarterly','yearly')),
    day_of_month INTEGER NOT NULL DEFAULT 1 CHECK(day_of_month BETWEEN 1 AND 31),
    first_due TEXT NOT NULL,
    next_due TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'automatic' CHECK(mode IN ('automatic','suggest')),
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','ended')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS recurring_occurrences (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    rule_id INTEGER NOT NULL REFERENCES recurring_rules(id) ON DELETE CASCADE,
    due_on TEXT NOT NULL,
    transaction_id INTEGER UNIQUE REFERENCES transactions(id) ON DELETE SET NULL,
    status TEXT NOT NULL CHECK(status IN ('booked','pending','skipped')),
    UNIQUE(rule_id, due_on)
  );

  CREATE TABLE IF NOT EXISTS budgets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category TEXT NOT NULL UNIQUE,
    amount_cents INTEGER NOT NULL CHECK(amount_cents >= 0)
  );

  CREATE TABLE IF NOT EXISTS savings_goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    target_cents INTEGER NOT NULL CHECK(target_cents > 0),
    current_cents INTEGER NOT NULL DEFAULT 0 CHECK(current_cents >= 0),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS savings_pots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#54d8b2',
    target_cents INTEGER NOT NULL DEFAULT 0 CHECK(target_cents >= 0),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS pot_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pot_id INTEGER NOT NULL REFERENCES savings_pots(id) ON DELETE CASCADE,
    amount_cents INTEGER NOT NULL,
    movement_type TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    booked_on TEXT NOT NULL,
    transaction_id INTEGER UNIQUE REFERENCES transactions(id) ON DELETE CASCADE,
    transfer_key TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`;

function columnsOf(db, table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
}

/**
 * Versionierte Migrationen. Jede läuft genau einmal, in einer Transaktion.
 * Neue Migration = neuer Eintrag mit der nächsthöheren Nummer am Ende.
 */
const MIGRATIONS = [
  {
    version: 1,
    name: 'transaction-pot-reference',
    up(db) {
      if (!columnsOf(db, 'transactions').includes('pot_id')) {
        db.exec('ALTER TABLE transactions ADD COLUMN pot_id INTEGER REFERENCES savings_pots(id) ON DELETE SET NULL');
      }
    }
  },
  {
    version: 2,
    name: 'query-performance-indexes',
    up(db) {
      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_transactions_booked_on ON transactions(booked_on, id);
        CREATE INDEX IF NOT EXISTS idx_recurring_rules_status_next_due ON recurring_rules(status, next_due);
        CREATE INDEX IF NOT EXISTS idx_recurring_occurrences_status_due ON recurring_occurrences(status, due_on);
        CREATE INDEX IF NOT EXISTS idx_pot_movements_pot_date ON pot_movements(pot_id, booked_on, id);
      `);
    }
  },
  {
    version: 3,
    name: 'recurring-occurrence-snapshots',
    up(db) {
      // Jede Fälligkeit merkt sich Bezeichnung, Betrag und Kategorie zum
      // Zeitpunkt ihrer Entstehung. Spätere Regeländerungen ändern sie nicht.
      const columns = columnsOf(db, 'recurring_occurrences');
      if (!columns.includes('description')) db.exec('ALTER TABLE recurring_occurrences ADD COLUMN description TEXT');
      if (!columns.includes('amount_cents')) db.exec('ALTER TABLE recurring_occurrences ADD COLUMN amount_cents INTEGER');
      if (!columns.includes('category')) db.exec('ALTER TABLE recurring_occurrences ADD COLUMN category TEXT');
      db.exec(`
        UPDATE recurring_occurrences
        SET description  = COALESCE(description,  (SELECT description  FROM recurring_rules r WHERE r.id = recurring_occurrences.rule_id)),
            amount_cents = COALESCE(amount_cents, (SELECT amount_cents FROM recurring_rules r WHERE r.id = recurring_occurrences.rule_id)),
            category     = COALESCE(category,     (SELECT category     FROM recurring_rules r WHERE r.id = recurring_occurrences.rule_id))
        WHERE description IS NULL OR amount_cents IS NULL OR category IS NULL;
      `);
    }
  }
];

function runMigrations(db) {
  const isApplied = db.prepare('SELECT 1 FROM schema_migrations WHERE version = ?');
  const markApplied = db.prepare('INSERT INTO schema_migrations(version, name) VALUES (?, ?)');
  for (const migration of MIGRATIONS) {
    if (isApplied.get(migration.version)) continue;
    db.transaction(() => {
      migration.up(db);
      markApplied.run(migration.version, migration.name);
    })();
  }
}

/** Neueste Schema-Version (wird auch ins Backup geschrieben). */
const SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

/** Öffnet (oder erstellt) die Datenbank und bringt das Schema auf den neuesten Stand. */
function openDatabase(dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL'); // bessere Performance, robuster bei Abstürzen
  db.pragma('foreign_keys = ON'); // SQLite prüft Fremdschlüssel nur mit diesem Schalter
  db.pragma('busy_timeout = 5000');
  db.exec(BASE_SCHEMA);
  runMigrations(db);
  return db;
}

/** Aktuelles Guthaben eines Spartopfs in Cent. */
function potBalance(db, potId) {
  return db.prepare('SELECT COALESCE(SUM(amount_cents), 0) AS balance FROM pot_movements WHERE pot_id = ?').get(potId).balance;
}

module.exports = { openDatabase, potBalance, SCHEMA_VERSION };
