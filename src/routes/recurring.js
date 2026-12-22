'use strict';

/**
 * Wiederkehrende Ausgaben (z. B. Miete, Versicherungen, Abos).
 *
 *   GET   /api/recurring                                   – Regeln, offene Vorschläge, 90-Tage-Vorschau
 *   POST  /api/recurring                                   – Regel anlegen
 *   PATCH /api/recurring/:id                               – Regel bearbeiten ODER {action: pause|resume|end}
 *   POST  /api/recurring/:id/occurrences/:occurrenceId/book – Vorschlag als Ausgabe buchen
 *   POST  /api/recurring/:id/occurrences/:occurrenceId/skip – Vorschlag verwerfen
 */

const express = require('express');
const { INTERVALS, validDate, firstScheduledDate, firstDueAfter, buildUpcoming, addDays, addMonthsDay } = require('../recurrence');
const { badRequest, notFound, toCents, parseId, cleanText } = require('../validation');

const MODES = ['automatic', 'suggest'];
const FORECAST_DAYS = 90;

/** Prüft die Felder einer Regel. Wirft bei Fehlern einen 400er. */
function validateRule(r) {
  const ok =
    r.description &&
    r.cents !== null &&
    r.category &&
    validDate(r.firstDue) &&
    INTERVALS.includes(r.interval) &&
    Number.isInteger(r.day) &&
    r.day >= 1 &&
    r.day <= 31 &&
    MODES.includes(r.mode);
  if (!ok) throw badRequest('Bitte Bezeichnung, Betrag, Kategorie, Intervall und Datum prüfen.');
}

module.exports = function recurringRoutes({ db, today, recurring }) {
  const router = express.Router();

  const getRule = db.prepare('SELECT * FROM recurring_rules WHERE id = ?');
  const allRules = db.prepare('SELECT * FROM recurring_rules ORDER BY status, next_due, id DESC');
  const pendingOccurrences = db.prepare(`
    SELECT o.id, o.rule_id, o.due_on, o.transaction_id, o.status,
           COALESCE(o.description,  r.description)  AS description,
           COALESCE(o.amount_cents, r.amount_cents) AS amount_cents,
           COALESCE(o.category,     r.category)     AS category
    FROM recurring_occurrences o
    JOIN recurring_rules r ON r.id = o.rule_id
    WHERE o.status = 'pending'
    ORDER BY o.due_on
  `);
  const insertRule = db.prepare(`
    INSERT INTO recurring_rules(description, amount_cents, category, interval, day_of_month, first_due, next_due, mode)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const updateStatus = db.prepare('UPDATE recurring_rules SET status = ?, next_due = ? WHERE id = ?');
  const updateRule = db.prepare(`
    UPDATE recurring_rules
    SET description = ?, amount_cents = ?, category = ?, interval = ?, day_of_month = ?, mode = ?, first_due = ?, next_due = ?
    WHERE id = ?
  `);
  const getPending = db.prepare("SELECT * FROM recurring_occurrences WHERE id = ? AND rule_id = ? AND status = 'pending'");
  const insertExpense = db.prepare(
    "INSERT INTO transactions(kind, amount_cents, category, description, booked_on) VALUES ('expense', ?, ?, ?, ?)"
  );
  const markBooked = db.prepare("UPDATE recurring_occurrences SET status = 'booked', transaction_id = ? WHERE id = ? AND status = 'pending'");
  const markSkipped = db.prepare("UPDATE recurring_occurrences SET status = 'skipped' WHERE id = ? AND rule_id = ? AND status = 'pending'");

  router.get('/', (_req, res) => {
    const todayISO = today();
    recurring.processRecurring(todayISO);
    const rules = allRules.all();
    const upcoming = buildUpcoming(rules, todayISO, FORECAST_DAYS, 100);
    res.json({
      rules,
      pending: pendingOccurrences.all(),
      upcoming,
      forecastDays: FORECAST_DAYS,
      forecastTotalCents: upcoming.reduce((sum, item) => sum + item.amount_cents, 0),
      today: todayISO
    });
  });

  router.post('/', (req, res) => {
    const b = req.body || {};
    const rule = {
      description: cleanText(b.description, 180),
      cents: toCents(b.amount),
      category: cleanText(b.category, 60),
      interval: b.interval ?? 'monthly',
      day: Number(b.day_of_month ?? 1),
      firstDue: b.first_due,
      mode: b.mode ?? 'automatic'
    };
    validateRule(rule);
    // Liegt der Start weit zurück ("Miete seit 2020"), wird höchstens ab dem Vormonat
    // nachgebucht – sonst entstünden auf einen Schlag Dutzende rückwirkende Buchungen.
    let nextDue = firstScheduledDate(rule.firstDue, rule.interval, rule.day);
    const earliest = addMonthsDay(today(), -1, 1); // 1. des Vormonats
    if (nextDue < earliest) {
      nextDue = firstDueAfter({ interval: rule.interval, day_of_month: rule.day }, nextDue, addDays(earliest, -1));
    }
    const info = insertRule.run(rule.description, rule.cents, rule.category, rule.interval, rule.day, rule.firstDue, nextDue, rule.mode);
    recurring.processRecurring(today()); // falls der erste Termin schon erreicht ist
    res.status(201).json(getRule.get(info.lastInsertRowid));
  });

  router.patch('/:id', (req, res) => {
    const id = parseId(req.params.id);
    const old = getRule.get(id);
    if (!old) throw notFound('Regel nicht gefunden.');
    const b = req.body || {};
    const todayISO = today();

    // 1) Statuswechsel: pausieren, fortsetzen, beenden
    if (['pause', 'resume', 'end'].includes(b.action)) {
      let nextDue = old.next_due;
      if (b.action === 'pause' || b.action === 'resume') {
        // Termine während einer Pause werden übersprungen, nicht nachgebucht.
        nextDue = firstDueAfter(old, nextDue, todayISO);
      }
      const status = { pause: 'paused', resume: 'active', end: 'ended' }[b.action];
      updateStatus.run(status, nextDue, id);
      return res.json(getRule.get(id));
    }

    // 2) Inhalt ändern. Vorher alles abrechnen, was nach den ALTEN Bedingungen fällig war.
    if (old.status === 'active') recurring.processRecurring(todayISO);
    const current = getRule.get(id);
    const rule = {
      description: cleanText(b.description ?? current.description, 180),
      cents: b.amount === undefined ? current.amount_cents : toCents(b.amount),
      category: cleanText(b.category ?? current.category, 60),
      interval: b.interval ?? current.interval,
      day: Number(b.day_of_month ?? current.day_of_month),
      firstDue: b.first_due ?? current.first_due,
      mode: b.mode ?? current.mode
    };
    validateRule(rule);

    const scheduleChanged =
      rule.interval !== current.interval || rule.day !== current.day_of_month || rule.firstDue !== current.first_due;
    let nextDue = current.next_due;
    if (scheduleChanged) {
      const candidate = firstScheduledDate(rule.firstDue, rule.interval, rule.day);
      nextDue = firstDueAfter({ interval: rule.interval, day_of_month: rule.day }, candidate, todayISO);
    }
    updateRule.run(rule.description, rule.cents, rule.category, rule.interval, rule.day, rule.mode, rule.firstDue, nextDue, id);
    res.json(getRule.get(id));
  });

  const bookPending = db.transaction((occurrenceId, ruleId) => {
    const o = getPending.get(occurrenceId, ruleId);
    if (!o) return null;
    const rule = getRule.get(ruleId) || {};
    const description = o.description ?? rule.description ?? '';
    const amountCents = o.amount_cents ?? rule.amount_cents;
    const category = o.category ?? rule.category;
    if (!amountCents || !category) throw badRequest('Fälligkeitsdaten sind unvollständig.');
    const tx = insertExpense.run(amountCents, category, description, o.due_on);
    markBooked.run(Number(tx.lastInsertRowid), o.id);
    return Number(tx.lastInsertRowid);
  });

  router.post('/:id/occurrences/:occurrenceId/book', (req, res) => {
    const transactionId = bookPending(parseId(req.params.occurrenceId), parseId(req.params.id));
    if (!transactionId) throw notFound('Offene Fälligkeit nicht gefunden oder bereits verarbeitet.');
    res.json({ ok: true, transaction_id: transactionId });
  });

  router.post('/:id/occurrences/:occurrenceId/skip', (req, res) => {
    const info = markSkipped.run(parseId(req.params.occurrenceId), parseId(req.params.id));
    if (!info.changes) throw notFound('Offene Fälligkeit nicht gefunden oder bereits verarbeitet.');
    res.json({ ok: true });
  });

  return router;
};
