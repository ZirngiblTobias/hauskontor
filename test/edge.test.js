'use strict';

/**
 * Randfälle und gezielte Fehlersuche. Jeder Test hier ist aus einer Frage entstanden:
 * "Was passiert, wenn …?"
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/create-app');
const { parseEuro, toCents } = require('../src/validation');

async function startApp({ today = '2026-11-15', now = null, auth = null } = {}) {
  let clock = now || new Date(`${today}T10:00:00Z`);
  const { app, db } = createApp({ dbPath: ':memory:', now: () => clock, auth });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  async function call(method, url, body, headers = {}) {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
    });
    const text = await res.text();
    let parsed = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      /* kein JSON */
    }
    return { status: res.status, body: parsed };
  }
  return {
    call,
    db,
    setToday: (iso) => (clock = new Date(`${iso}T10:00:00Z`)),
    close: () => new Promise((r) => server.close(() => (db.close(), r())))
  };
}

const tx = (over = {}) => ({ kind: 'expense', amount: 10, category: 'Lebensmittel', booked_on: '2026-11-10', ...over });

test('Beträge: deutsche und englische Schreibweise', () => {
  assert.equal(parseEuro('1.234,56'), 1234.56);
  assert.equal(parseEuro('1.234'), 1234); // Tausenderpunkt, nicht 1,23 €
  assert.equal(parseEuro('12.000.000'), 12000000);
  assert.equal(parseEuro('0.50'), 0.5);
  assert.equal(parseEuro('12.5'), 12.5);
  assert.equal(parseEuro('12,5 €'), 12.5);
  assert.ok(Number.isNaN(parseEuro('1,2,3')));
  assert.ok(Number.isNaN(parseEuro('zwölf')));
  assert.ok(Number.isNaN(parseEuro(null)));
  assert.equal(toCents('0,29'), 29);
  assert.equal(toCents('1,005'), 101); // kaufmännisch gerundet
  assert.equal(toCents(Infinity), null);
  assert.equal(toCents('0'), null);
  assert.equal(toCents('0', { allowZero: true }), 0);
  assert.equal(toCents('100000001'), null);
});

test('Zeitzone: kurz nach Mitternacht in Berlin zählt schon der neue Monat', async (t) => {
  const api = await startApp({ now: new Date('2026-11-30T23:30:00Z') }); // 00:30 Uhr am 1.12. in Berlin
  t.after(api.close);
  const s = (await api.call('GET', '/api/summary')).body;
  assert.equal(s.today, '2026-12-01');
  assert.equal(s.month, '2026-12');
});

test('Monatsübersicht: ungültiger Monat fällt auf heute zurück, leerer Monat ist 0', async (t) => {
  const api = await startApp();
  t.after(api.close);
  for (const m of ['2026-13', 'abc', '2026-1', '']) assert.equal((await api.call('GET', `/api/summary?month=${m}`)).body.month, '2026-11');
  const empty = (await api.call('GET', '/api/summary?month=1999-01')).body;
  assert.deepEqual(empty.totals, { income: 0, expenses: 0, savings: 0, remaining: 0 });
  // Grenze: Buchung am letzten Tag zählt zum Monat, am 1. des Folgemonats nicht
  await api.call('POST', '/api/transactions', tx({ booked_on: '2026-11-30' }));
  await api.call('POST', '/api/transactions', tx({ booked_on: '2026-12-01' }));
  assert.equal((await api.call('GET', '/api/summary?month=2026-11')).body.totals.expenses, 1000);
});

test('Buchungen: Grenzen, Texte und Fehler', async (t) => {
  const api = await startApp();
  t.after(api.close);
  assert.equal((await api.call('POST', '/api/transactions', tx({ amount: '100000001' }))).status, 400);
  assert.equal((await api.call('POST', '/api/transactions', tx({ amount: 0 }))).status, 400);
  assert.equal((await api.call('POST', '/api/transactions', tx({ category: '   ' }))).status, 400);
  assert.equal((await api.call('POST', '/api/transactions', tx({ amount: { x: 1 } }))).status, 400);
  assert.equal((await api.call('POST', '/api/transactions', tx({ kind: 'income', pot_id: 1 }))).status, 400);
  assert.equal((await api.call('POST', '/api/transactions', tx({ pot_id: 999 }))).status, 400);
  const long = await api.call('POST', '/api/transactions', tx({ description: 'x'.repeat(500), amount: '1.234' }));
  assert.equal(long.status, 201);
  assert.equal(long.body.description.length, 180);
  assert.equal(long.body.amount_cents, 123400);
  assert.equal((await api.call('DELETE', '/api/transactions/999')).status, 404);
  assert.equal((await api.call('DELETE', '/api/transactions/abc')).status, 404);
  assert.equal((await api.call('POST', '/api/transactions', '{kaputt')).status, 400);
});

test('Spartöpfe: Guthaben kann nie negativ werden', async (t) => {
  const api = await startApp();
  t.after(api.close);
  const pot = (await api.call('POST', '/api/pots', { name: 'Urlaub', target: '' })).body;
  const other = (await api.call('POST', '/api/pots', { name: 'Auto', color: 'rot' })).body;
  assert.equal(other.color, '#54d8b2'); // ungültige Farbe -> Standard
  // 100 € per Sparbuchung in den Topf, dann 100 € aus dem Topf ausgeben
  const save = (await api.call('POST', '/api/transactions', tx({ category: 'Sparen', amount: 100, pot_id: pot.id }))).body;
  await api.call('POST', '/api/transactions', tx({ category: 'Freizeit', amount: 100, pot_id: pot.id }));
  // Die Sparbuchung zu löschen würde den Topf auf −100 € setzen
  const del = await api.call('DELETE', `/api/transactions/${save.id}`);
  assert.equal(del.status, 409);
  const pots = (await api.call('GET', '/api/summary')).body.pots;
  assert.equal(pots.find((p) => p.id === pot.id).balance_cents, 0);
  // Entnahme/Umbuchung über Guthaben hinaus
  assert.equal((await api.call('POST', `/api/pots/${pot.id}/movements`, { type: 'Entnahme', amount: 1, booked_on: '2026-11-10' })).status, 400);
  assert.equal((await api.call('POST', '/api/pot-transfers', { from_id: pot.id, to_id: other.id, amount: 1, booked_on: '2026-11-10' })).status, 400);
  assert.equal((await api.call('POST', '/api/pot-transfers', { from_id: pot.id, to_id: pot.id, amount: 1, booked_on: '2026-11-10' })).status, 400);
  assert.equal((await api.call('POST', `/api/pots/${pot.id}/movements`, { type: 'Diebstahl', amount: 1, booked_on: '2026-11-10' })).status, 400);
  assert.equal((await api.call('POST', '/api/pots/999/movements', { type: 'Einzahlung', amount: 1, booked_on: '2026-11-10' })).status, 400);
  // Löschen einer Ausgabe aus dem Topf gibt das Geld zurück
  await api.call('POST', `/api/pots/${pot.id}/movements`, { type: 'Einzahlung', amount: 50, booked_on: '2026-11-10' });
  const spend = (await api.call('POST', '/api/transactions', tx({ category: 'Freizeit', amount: 30, pot_id: pot.id }))).body;
  await api.call('DELETE', `/api/transactions/${spend.id}`);
  assert.equal((await api.call('GET', '/api/summary')).body.pots.find((p) => p.id === pot.id).balance_cents, 5000);
});

test('Budgets und Sparziele', async (t) => {
  const api = await startApp();
  t.after(api.close);
  assert.equal((await api.call('POST', '/api/budgets', { category: 'Sparen', amount: 100 })).status, 400);
  assert.equal((await api.call('POST', '/api/budgets', { category: 'Lebensmittel', amount: 0 })).status, 201);
  await api.call('POST', '/api/budgets', { category: 'Lebensmittel', amount: '450' }); // überschreibt
  const budgets = (await api.call('GET', '/api/summary')).body.budgets;
  assert.equal(budgets.length, 1);
  assert.equal(budgets[0].amount_cents, 45000);
  assert.equal((await api.call('POST', '/api/goals', { name: 'Ziel', target: 0 })).status, 400);
  const goal = (await api.call('POST', '/api/goals', { name: 'Fahrrad', target: 1400 })).body;
  assert.equal((await api.call('PATCH', `/api/goals/${goal.id}`, { current: -1 })).status, 400);
  assert.equal((await api.call('PATCH', `/api/goals/${goal.id}`, { current: '1.500' })).status, 200);
  assert.equal((await api.call('PATCH', '/api/goals/999', { current: 1 })).status, 404);
});

test('Fixkosten: Monatsende, Schaltjahr, Quartal', async (t) => {
  const api = await startApp({ today: '2028-01-15' });
  t.after(api.close);
  const end = (await api.call('POST', '/api/recurring', { description: 'Ende', amount: 10, category: 'Wohnen', day_of_month: 31, first_due: '2028-02-01', mode: 'suggest' })).body;
  assert.equal(end.next_due, '2028-02-29');
  const yearly = (await api.call('POST', '/api/recurring', { description: 'Jahr', amount: 10, category: 'Wohnen', interval: 'yearly', day_of_month: 29, first_due: '2028-02-01' })).body;
  api.setToday('2029-03-01');
  const r = (await api.call('GET', '/api/recurring')).body;
  const rule = r.rules.find((x) => x.id === yearly.id);
  assert.equal(rule.next_due, '2030-02-28');
  const booked = api.db.prepare('SELECT booked_on FROM transactions ORDER BY booked_on').all().map((x) => x.booked_on);
  assert.deepEqual(booked, ['2028-02-29', '2029-02-28']);
  assert.equal((await api.call('POST', '/api/recurring', { description: 'x', amount: 1, category: 'Wohnen', interval: 'täglich', first_due: '2028-01-01' })).status, 400);
  assert.equal((await api.call('POST', '/api/recurring', { description: 'x', amount: 1, category: 'Wohnen', day_of_month: 32, first_due: '2028-01-01' })).status, 400);
  assert.equal((await api.call('POST', '/api/recurring', { description: 'x', amount: 1, category: 'Wohnen', day_of_month: '', first_due: '2028-01-01' })).status, 400);
  assert.equal((await api.call('PATCH', '/api/recurring/999', { action: 'pause' })).status, 404);
});

test('Fixkosten mit Startdatum weit in der Vergangenheit buchen nicht Jahre nach', async (t) => {
  const api = await startApp({ today: '2026-11-15' });
  t.after(api.close);
  // "Miete seit 2020" – soll nicht 70 Mieten rückwirkend buchen
  await api.call('POST', '/api/recurring', { description: 'Miete', amount: 950, category: 'Wohnen', day_of_month: 1, first_due: '2020-01-01' });
  const booked = api.db.prepare('SELECT booked_on FROM transactions ORDER BY booked_on').all().map((x) => x.booked_on);
  assert.ok(booked.length <= 2, `${booked.length} Buchungen: ${booked.join(', ')}`);
  assert.ok(booked.includes('2026-11-01'));
});

test('Fixkosten: gelöschte Buchung wird nicht erneut gebucht, Betragsänderung gilt nur künftig', async (t) => {
  const api = await startApp({ today: '2026-11-15' });
  t.after(api.close);
  const rule = (await api.call('POST', '/api/recurring', { description: 'Abo', amount: 10, category: 'Freizeit', day_of_month: 5, first_due: '2026-11-01' })).body;
  const first = api.db.prepare('SELECT id FROM transactions').get();
  await api.call('DELETE', `/api/transactions/${first.id}`);
  await api.call('GET', '/api/recurring');
  assert.equal(api.db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n, 0);
  await api.call('PATCH', `/api/recurring/${rule.id}`, { amount: 12 });
  api.setToday('2026-12-06');
  await api.call('GET', '/api/summary');
  const amounts = api.db.prepare('SELECT amount_cents FROM transactions ORDER BY booked_on').all().map((x) => x.amount_cents);
  assert.deepEqual(amounts, [1200]);
  // Beenden: keine weiteren Buchungen
  await api.call('PATCH', `/api/recurring/${rule.id}`, { action: 'end' });
  api.setToday('2027-03-01');
  await api.call('GET', '/api/summary');
  assert.equal(api.db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n, 1);
});

test('Wiederherstellung: falsches Format, kaputte Verweise, altes Backup', async (t) => {
  const api = await startApp();
  t.after(api.close);
  await api.call('POST', '/api/transactions', tx({ description: 'bleibt' }));
  assert.equal((await api.call('POST', '/api/restore', { hallo: 'welt' })).status, 400);
  const broken = { transactions: [{ id: 1, kind: 'expense', amount_cents: 100, category: 'X', booked_on: '2026-11-01', pot_id: 77 }], budgets: [], savings_goals: [] };
  assert.equal((await api.call('POST', '/api/restore', broken)).status, 400);
  assert.equal((await api.call('GET', '/api/summary')).body.transactions[0].description, 'bleibt');
  const invalid = { transactions: [{ id: 1, kind: 'quatsch', amount_cents: 100, category: 'X', booked_on: '2026-11-01' }], budgets: [], savings_goals: [] };
  assert.equal((await api.call('POST', '/api/restore', invalid)).status, 400);
  const old = { transactions: [{ id: 1, kind: 'income', amount_cents: 5000, category: 'Gehalt', booked_on: '2026-11-01' }], budgets: [], savings_goals: [] };
  assert.equal((await api.call('POST', '/api/restore', old)).status, 200);
  assert.equal((await api.call('GET', '/api/summary')).body.totals.income, 5000);
  assert.equal((await api.call('POST', '/api/restore', { ...old, app: 'hauskontor', schemaVersion: 99 })).status, 400);
});

test('Basic Auth: falsche Daten, Sonderzeichen im Passwort', async (t) => {
  const api = await startApp({ auth: { user: 'tobi', password: 'pässwört:mit:doppelpunkt' } });
  t.after(api.close);
  const h = (u, p) => ({ Authorization: `Basic ${Buffer.from(`${u}:${p}`).toString('base64')}` });
  assert.equal((await api.call('GET', '/api/summary', undefined, h('tobi', 'falsch'))).status, 401);
  assert.equal((await api.call('GET', '/api/summary', undefined, { Authorization: 'Basic ###' })).status, 401);
  assert.equal((await api.call('GET', '/api/summary', undefined, h('tobi', 'pässwört:mit:doppelpunkt'))).status, 200);
  assert.equal((await api.call('GET', '/api/health')).status, 200);
});

test('Fremde Webseiten können nichts auslösen (CSRF-Schutz)', async (t) => {
  const api = await startApp();
  t.after(api.close);
  // Verstecktes Formular einer fremden Seite: text/plain bzw. Formular-Daten
  for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x']) {
    const res = await api.call('POST', '/api/transactions', 'kind=expense&amount=999', { 'Content-Type': type });
    assert.equal(res.status, 415, type);
  }
  // fetch von fremder Adresse (Origin passt nicht zur Host-Adresse)
  const evil = await api.call('POST', '/api/transactions', tx(), { Origin: 'https://boese.example' });
  assert.equal(evil.status, 403);
  assert.equal(api.db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n, 0);
  // eigene Seite und Aufrufe ohne Origin (z. B. curl) funktionieren weiter
  assert.equal((await api.call('POST', '/api/transactions', tx())).status, 201);
  // Lesen bleibt ohne Einschränkung möglich
  assert.equal((await api.call('GET', '/api/summary?month=2026-11', undefined, { 'Content-Type': 'text/plain' })).status, 200);
});
