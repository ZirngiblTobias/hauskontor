'use strict';

/**
 * POST   /api/transactions      – neue Buchung (Einnahme oder Ausgabe)
 * DELETE /api/transactions/:id  – Buchung löschen
 *
 * Spartopf-Logik bei einer Buchung mit pot_id:
 *   - Kategorie "Sparen": Geld wandert in den Topf (Topf +Betrag)
 *   - andere Ausgabe:     Geld wird aus dem Topf bezahlt (Topf −Betrag)
 * Die passende Topf-Bewegung hängt per transaction_id an der Buchung und wird
 * beim Löschen der Buchung automatisch mitgelöscht (ON DELETE CASCADE).
 */

const express = require('express');
const { validDate } = require('../recurrence');
const { SAVINGS_CATEGORY } = require('../categories');
const { potBalance } = require('../db');
const { badRequest, notFound, conflict, toCents, parseId, cleanText } = require('../validation');

module.exports = function transactionRoutes({ db }) {
  const router = express.Router();

  const potExists = db.prepare('SELECT 1 FROM savings_pots WHERE id = ?');
  const insertTransaction = db.prepare(`
    INSERT INTO transactions(kind, amount_cents, category, description, booked_on, pot_id)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const insertPotMovement = db.prepare(`
    INSERT INTO pot_movements(pot_id, amount_cents, movement_type, description, booked_on, transaction_id)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const getTransaction = db.prepare('SELECT * FROM transactions WHERE id = ?');
  const deleteTransaction = db.prepare('DELETE FROM transactions WHERE id = ?');

  const createTransaction = db.transaction((t) => {
    const info = insertTransaction.run(t.kind, t.cents, t.category, t.description, t.bookedOn, t.potId);
    if (t.potId !== null) {
      const isSaving = t.category === SAVINGS_CATEGORY;
      insertPotMovement.run(
        t.potId,
        isSaving ? t.cents : -t.cents,
        isSaving ? 'Einzahlung' : 'Ausgabe',
        (t.description || t.category).slice(0, 180),
        t.bookedOn,
        info.lastInsertRowid
      );
    }
    return getTransaction.get(info.lastInsertRowid);
  });

  router.post('/', (req, res) => {
    const body = req.body || {};
    const kind = body.kind;
    const cents = toCents(body.amount);
    const category = cleanText(body.category, 60);
    const bookedOn = body.booked_on;

    if (!['income', 'expense'].includes(kind) || cents === null || !category || !validDate(bookedOn)) {
      throw badRequest('Bitte Betrag, Art, Kategorie und Datum prüfen.');
    }
    if (kind === 'income' && category === SAVINGS_CATEGORY) {
      throw badRequest('Sparen ist eine Ausgabenkategorie.');
    }

    let potId = null;
    if (body.pot_id !== null && body.pot_id !== undefined && body.pot_id !== '') {
      potId = parseId(body.pot_id);
      if (potId === null || !potExists.get(potId)) throw badRequest('Der ausgewählte Spartopf existiert nicht.');
      if (kind !== 'expense') throw badRequest('Einen Spartopf bitte nur bei Ausgaben oder Sparbuchungen verwenden.');
      if (category !== SAVINGS_CATEGORY && potBalance(db, potId) < cents) {
        throw badRequest('Der Spartopf hat nicht genug Guthaben für diese Ausgabe.');
      }
    }

    const created = createTransaction({
      kind,
      cents,
      category,
      description: cleanText(body.description, 180),
      bookedOn,
      potId
    });
    res.status(201).json(created);
  });

  const linkedMovement = db.prepare('SELECT pot_id, amount_cents FROM pot_movements WHERE transaction_id = ?');

  router.delete('/:id', (req, res) => {
    const id = parseId(req.params.id);
    db.transaction(() => {
      // Hat die Buchung Geld in einen Spartopf eingezahlt, muss es dort noch liegen –
      // sonst würde der Topf durch das Löschen ins Minus rutschen.
      const movement = id ? linkedMovement.get(id) : null;
      if (movement && movement.amount_cents > 0 && potBalance(db, movement.pot_id) < movement.amount_cents) {
        throw conflict('Das Geld aus dieser Sparbuchung wurde schon aus dem Spartopf ausgegeben oder verschoben. Lösche zuerst die spätere Ausgabe.');
      }
      const info = deleteTransaction.run(id);
      if (!info.changes) throw notFound('Buchung nicht gefunden.');
    })();
    res.status(204).end();
  });

  return router;
};
