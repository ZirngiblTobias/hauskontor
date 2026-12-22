'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  validDate, firstScheduledDate, nextOccurrence, firstDueAfter, buildUpcoming
} = require('../src/recurrence');

test('validDate accepts real calendar dates and rejects impossible dates', () => {
  assert.equal(validDate('2024-02-29'), true);
  assert.equal(validDate('2025-02-29'), false);
  assert.equal(validDate('2026-02-31'), false);
  assert.equal(validDate('2026-13-01'), false);
  assert.equal(validDate('no-date'), false);
});

test('monthly day 31 clamps in February and returns to day 31 in March', () => {
  const rule = { interval: 'monthly', day_of_month: 31 };
  assert.equal(firstScheduledDate('2027-02-01', 'monthly', 31), '2027-02-28');
  assert.equal(nextOccurrence(rule, '2027-02-28'), '2027-03-31');
});

test('first due date selects the day in its start month', () => {
  assert.equal(firstScheduledDate('2026-11-01', 'monthly', 3), '2026-11-03');
  assert.equal(firstScheduledDate('2026-11-01', 'weekly', 3), '2026-11-01');
});

test('quarterly and weekly schedules advance by the correct interval', () => {
  assert.equal(nextOccurrence({ interval: 'quarterly', day_of_month: 3 }, '2026-11-03'), '2027-02-03');
  assert.equal(nextOccurrence({ interval: 'weekly', day_of_month: 3 }, '2026-11-01'), '2026-11-08');
});

test('yearly February 29 schedule recovers on the next leap year', () => {
  const rule = { interval: 'yearly', day_of_month: 29 };
  assert.equal(nextOccurrence(rule, '2024-02-29'), '2025-02-28');
  assert.equal(nextOccurrence(rule, '2025-02-28'), '2026-02-28');
  assert.equal(nextOccurrence(rule, '2027-02-28'), '2028-02-29');
});

test('resuming a paused rule skips past due dates instead of catching up', () => {
  const rule = { interval: 'monthly', day_of_month: 3 };
  assert.equal(firstDueAfter(rule, '2026-08-03', '2026-10-25'), '2026-11-03');
  assert.equal(firstDueAfter(rule, '2026-11-03', '2026-10-25'), '2026-11-03');
});

test('upcoming forecast includes only active rules within the horizon', () => {
  const rules = [
    { id: 1, description: 'Miete', amount_cents: 95000, category: 'Wohnen', interval: 'monthly', day_of_month: 3, mode: 'automatic', status: 'active', next_due: '2026-11-03' },
    { id: 2, description: 'Alte Regel', amount_cents: 1000, category: 'Sonstiges', interval: 'monthly', day_of_month: 3, mode: 'automatic', status: 'ended', next_due: '2026-11-03' },
    { id: 3, description: 'Pausiert', amount_cents: 1000, category: 'Sonstiges', interval: 'monthly', day_of_month: 3, mode: 'automatic', status: 'paused', next_due: '2026-11-03' }
  ];
  const result = buildUpcoming(rules, '2026-10-25', 90, 100);
  assert.deepEqual(result.map(x => x.due_on), ['2026-11-03', '2026-12-03', '2027-01-03']);
  assert.ok(result.every(x => x.rule_id === 1));
  assert.equal(result.reduce((sum, x) => sum + x.amount_cents, 0), 285000);
});
