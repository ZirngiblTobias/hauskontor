'use strict';

/**
 * GET /api/summary?month=YYYY-MM  – alles, was die Startseite für einen Monat braucht
 * GET /api/categories             – feste Kategorien für Einnahmen und Ausgaben
 */

const express = require('express');
const { validMonth, nextMonthStart } = require('../recurrence');
const { CATEGORIES, SAVINGS_CATEGORY } = require('../categories');

module.exports = function summaryRoutes({ db, today, recurring }) {
  const router = express.Router();

  const totalsByCategory = db.prepare(`
    SELECT kind, category, SUM(amount_cents) AS total
    FROM transactions
    WHERE booked_on >= ? AND booked_on < ?
    GROUP BY kind, category
  `);
  const transactionsInRange = db.prepare(`
    SELECT * FROM transactions
    WHERE booked_on >= ? AND booked_on < ?
    ORDER BY booked_on DESC, id DESC
  `);
  const allBudgets = db.prepare('SELECT * FROM budgets ORDER BY category');
  const allGoals = db.prepare('SELECT * FROM savings_goals ORDER BY id DESC');
  const allPots = db.prepare(`
    SELECT p.*, COALESCE(SUM(m.amount_cents), 0) AS balance_cents
    FROM savings_pots p
    LEFT JOIN pot_movements m ON m.pot_id = p.id
    GROUP BY p.id
    ORDER BY p.id
  `);
  const recentMovements = db.prepare(`
    SELECT m.*, p.name AS pot_name, p.color AS pot_color
    FROM pot_movements m
    JOIN savings_pots p ON p.id = m.pot_id
    ORDER BY m.booked_on DESC, m.id DESC
    LIMIT 30
  `);

  router.get('/categories', (_req, res) => res.json(CATEGORIES));

  router.get('/summary', (req, res) => {
    const todayISO = today();
    recurring.processRecurring(todayISO);

    const month = validMonth(req.query.month) ? req.query.month : todayISO.slice(0, 7);
    const start = `${month}-01`;
    const end = nextMonthStart(month); // exklusiv

    const byCategory = totalsByCategory.all(start, end);
    const sum = (filter) => byCategory.filter(filter).reduce((s, x) => s + x.total, 0);
    const income = sum((x) => x.kind === 'income');
    const savings = sum((x) => x.kind === 'expense' && x.category === SAVINGS_CATEGORY);
    const expenses = sum((x) => x.kind === 'expense' && x.category !== SAVINGS_CATEGORY);

    res.json({
      month,
      today: todayISO,
      totals: { income, expenses, savings, remaining: income - expenses - savings },
      byCategory,
      transactions: transactionsInRange.all(start, end),
      budgets: allBudgets.all(),
      goals: allGoals.all(),
      pots: allPots.all(),
      movements: recentMovements.all()
    });
  });

  return router;
};
