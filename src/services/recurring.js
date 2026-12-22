'use strict';

/**
 * Verarbeitung wiederkehrender Regeln.
 *
 * Ablauf von processRecurring():
 *   Für jede aktive Regel werden alle Termine bis einschließlich heute abgearbeitet.
 *   - Modus "automatic": es entsteht eine Ausgabe in `transactions` und ein
 *     Eintrag in `recurring_occurrences` mit Status "booked".
 *   - Modus "suggest": nur ein Eintrag mit Status "pending" (Vorschlag).
 *   Danach wird `next_due` der Regel auf den nächsten zukünftigen Termin gesetzt.
 *
 * Schutz vor Doppelbuchungen: In `recurring_occurrences` ist (rule_id, due_on)
 * eindeutig. Selbst wenn die Funktion mehrfach gleichzeitig läuft, kann jeder
 * Termin nur einmal entstehen.
 */

const { nextOccurrence } = require('../recurrence');

const MAX_CATCH_UP = 240; // höchstens so viele Termine pro Regel nachholen

function createRecurringService(db) {
  const findOccurrence = db.prepare('SELECT id FROM recurring_occurrences WHERE rule_id = ? AND due_on = ?');
  const insertExpense = db.prepare(
    "INSERT INTO transactions(kind, amount_cents, category, description, booked_on) VALUES ('expense', ?, ?, ?, ?)"
  );
  const insertOccurrence = db.prepare(`
    INSERT INTO recurring_occurrences(rule_id, due_on, transaction_id, status, description, amount_cents, category)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const activeRules = db.prepare("SELECT * FROM recurring_rules WHERE status = 'active'");
  const setNextDue = db.prepare('UPDATE recurring_rules SET next_due = ? WHERE id = ?');

  /** Legt einen Termin an – gebucht oder als Vorschlag. Existiert er schon, passiert nichts. */
  function createOccurrence(rule, due, status) {
    if (findOccurrence.get(rule.id, due)) return;
    let transactionId = null;
    if (status === 'booked') {
      // Wiederkehrende Regeln sind keinem Spartopf zugeordnet. Die Ausgabe
      // verändert also nie ein Topf-Guthaben und wird nicht doppelt gezählt.
      const tx = insertExpense.run(rule.amount_cents, rule.category, rule.description, due);
      transactionId = Number(tx.lastInsertRowid);
    }
    insertOccurrence.run(rule.id, due, transactionId, status, rule.description, rule.amount_cents, rule.category);
  }

  /** Eine Regel bis heute abarbeiten – komplett in einer Transaktion. */
  const processRule = db.transaction((rule, todayISO) => {
    let due = rule.next_due;
    let guard = 0;
    while (due <= todayISO && guard++ < MAX_CATCH_UP) {
      createOccurrence(rule, due, rule.mode === 'automatic' ? 'booked' : 'pending');
      due = nextOccurrence(rule, due);
    }
    if (due !== rule.next_due) setNextDue.run(due, rule.id);
  });

  /** Alle aktiven Regeln bis `todayISO` verarbeiten. */
  function processRecurring(todayISO) {
    for (const rule of activeRules.all()) processRule(rule, todayISO);
  }

  return { processRecurring };
}

module.exports = { createRecurringService };
