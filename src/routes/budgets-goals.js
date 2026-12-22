'use strict';

/**
 * Budgets (Monatslimit pro Ausgabenkategorie)
 *   POST   /api/budgets       – anlegen oder überschreiben (eine Zeile pro Kategorie)
 *   DELETE /api/budgets/:id
 *
 * Sparziele (einfacher Fortschrittsbalken, unabhängig von Buchungen)
 *   POST   /api/goals
 *   PATCH  /api/goals/:id     – aktuellen Sparstand setzen
 *   DELETE /api/goals/:id
 *
 * Wichtig: Der Stand eines Sparziels wird NICHT als Ausgabe verbucht.
 */

const express = require('express');
const { SAVINGS_CATEGORY } = require('../categories');
const { badRequest, notFound, toCents, parseId, cleanText } = require('../validation');

function budgetRoutes({ db }) {
  const router = express.Router();
  const upsertBudget = db.prepare(`
    INSERT INTO budgets(category, amount_cents) VALUES (?, ?)
    ON CONFLICT(category) DO UPDATE SET amount_cents = excluded.amount_cents
  `);
  const deleteBudget = db.prepare('DELETE FROM budgets WHERE id = ?');

  router.post('/', (req, res) => {
    const { category, amount } = req.body || {};
    const name = cleanText(category, 60);
    const cents = toCents(amount, { allowZero: true });
    if (!name || name === SAVINGS_CATEGORY || cents === null) {
      throw badRequest('Bitte eine normale Ausgabenkategorie und ein gültiges Budget angeben.');
    }
    upsertBudget.run(name, cents);
    res.status(201).json({ ok: true });
  });

  router.delete('/:id', (req, res) => {
    deleteBudget.run(parseId(req.params.id));
    res.status(204).end();
  });

  return router;
}

function goalRoutes({ db }) {
  const router = express.Router();
  const insertGoal = db.prepare('INSERT INTO savings_goals(name, target_cents) VALUES (?, ?)');
  const getGoal = db.prepare('SELECT * FROM savings_goals WHERE id = ?');
  const updateCurrent = db.prepare('UPDATE savings_goals SET current_cents = ? WHERE id = ?');
  const deleteGoal = db.prepare('DELETE FROM savings_goals WHERE id = ?');

  router.post('/', (req, res) => {
    const { name, target } = req.body || {};
    const cleanName = cleanText(name, 100);
    const cents = toCents(target);
    if (!cleanName || cents === null) throw badRequest('Bitte Name und Zielbetrag prüfen.');
    const info = insertGoal.run(cleanName, cents);
    res.status(201).json(getGoal.get(info.lastInsertRowid));
  });

  router.patch('/:id', (req, res) => {
    const cents = toCents((req.body || {}).current, { allowZero: true });
    if (cents === null) throw badRequest('Ungültiger Sparstand.');
    const info = updateCurrent.run(cents, parseId(req.params.id));
    if (!info.changes) throw notFound('Sparziel nicht gefunden.');
    res.json({ ok: true });
  });

  router.delete('/:id', (req, res) => {
    deleteGoal.run(parseId(req.params.id));
    res.status(204).end();
  });

  return router;
}

module.exports = { budgetRoutes, goalRoutes };
