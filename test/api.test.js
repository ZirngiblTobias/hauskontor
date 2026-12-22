'use strict';

/**
 * Integrationstests für die HTTP-API.
 * Jeder Test startet eine eigene App mit In-Memory-Datenbank und fester Uhrzeit.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/create-app');

/** Startet eine Test-App und liefert eine kleine fetch-Hilfe zurück. */
async function startApp({ today = '2026-11-15', auth = null } = {}) {
  let clock = new Date(`${today}T10:00:00Z`);
  const { app, db } = createApp({ dbPath: ':memory:', now: () => clock, auth });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  async function call(method, url, body, headers = {}) {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
  }
  return {
    call,
    base,
    db,
    setToday: (iso) => { clock = new Date(`${iso}T10:00:00Z`); },
    close: () => new Promise((resolve) => server.close(() => { db.close(); resolve(); }))
  };
}

test('Buchungen fließen korrekt in die Monatsübersicht ein', async (t) => {
  const api = await startApp();
  t.after(api.close);

  await api.call('POST', '/api/transactions', { kind: 'income', amount: 3000, category: 'Gehalt', booked_on: '2026-11-01' });
  await api.call('POST', '/api/transactions', { kind: 'expense', amount: '120,50', category: 'Lebensmittel', booked_on: '2026-11-03' });
  await api.call('POST', '/api/transactions', { kind: 'expense', amount: 500, category: 'Sparen', booked_on: '2026-11-04' });
  await api.call('POST', '/api/transactions', { kind: 'expense', amount: 99, category: 'Freizeit', booked_on: '2026-12-01' });

  const { body } = await api.call('GET', '/api/summary?month=2026-11');
  assert.deepEqual(body.totals, { income: 300000, expenses: 12050, savings: 50000, remaining: 237950 });
  assert.equal(body.transactions.length, 3);
});

test('Ungültige Eingaben werden mit 400 und deutscher Meldung abgelehnt', async (t) => {
  const api = await startApp();
  t.after(api.close);

  const cases = [
    { kind: 'expense', amount: -5, category: 'Wohnen', booked_on: '2026-11-01' },
    { kind: 'expense', amount: 5, category: 'Wohnen', booked_on: '2026-02-30' },
    { kind: 'income', amount: 5, category: 'Sparen', booked_on: '2026-11-01' },
    { kind: 'foo', amount: 5, category: 'Wohnen', booked_on: '2026-11-01' }
  ];
  for (const payload of cases) {
    const res = await api.call('POST', '/api/transactions', payload);
    assert.equal(res.status, 400, JSON.stringify(payload));
    assert.ok(res.body.error);
  }
});

test('Kaputtes JSON und unbekannte API-Pfade liefern JSON-Fehler', async (t) => {
  const api = await startApp();
  t.after(api.close);

  const res = await fetch(`${api.base}/api/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{kaputt'
  });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'Ungültige JSON-Daten.');

  const unknown = await api.call('GET', '/api/gibtsnicht');
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error, 'Unbekannter API-Endpunkt.');
});

test('Spartöpfe: Einzahlung, Ausgabe aus dem Topf, Umbuchung und Löschschutz', async (t) => {
  const api = await startApp();
  t.after(api.close);

  const urlaub = (await api.call('POST', '/api/pots', { name: 'Urlaub', target: 2000 })).body;
  const spass = (await api.call('POST', '/api/pots', { name: 'Spaß' })).body;

  // Sparbuchung mit Topf -> Topf +300
  await api.call('POST', '/api/transactions', { kind: 'expense', amount: 300, category: 'Sparen', booked_on: '2026-11-02', pot_id: urlaub.id });
  // Ausgabe aus dem Topf -> Topf -100
  const ausgabe = await api.call('POST', '/api/transactions', { kind: 'expense', amount: 100, category: 'Freizeit', booked_on: '2026-11-05', pot_id: urlaub.id });
  assert.equal(ausgabe.status, 201);
  // zu große Ausgabe -> abgelehnt
  const zuViel = await api.call('POST', '/api/transactions', { kind: 'expense', amount: 1000, category: 'Freizeit', booked_on: '2026-11-05', pot_id: urlaub.id });
  assert.equal(zuViel.status, 400);
  // Umbuchung 50 nach "Spaß"
  const transfer = await api.call('POST', '/api/pot-transfers', { from_id: urlaub.id, to_id: spass.id, amount: 50, booked_on: '2026-11-06' });
  assert.equal(transfer.status, 200);

  let pots = (await api.call('GET', '/api/summary?month=2026-11')).body.pots;
  assert.deepEqual(pots.map((p) => p.balance_cents), [15000, 5000]);

  // Löschen der Ausgabe nimmt die Topfbewegung mit -> Urlaub wieder 250 €
  await api.call('DELETE', `/api/transactions/${ausgabe.body.id}`);
  pots = (await api.call('GET', '/api/summary?month=2026-11')).body.pots;
  assert.equal(pots[0].balance_cents, 25000);

  // Topf mit Guthaben darf nicht gelöscht werden
  const del = await api.call('DELETE', `/api/pots/${spass.id}`);
  assert.equal(del.status, 409);
  await api.call('POST', `/api/pots/${spass.id}/movements`, { amount: 50, type: 'Entnahme', booked_on: '2026-11-07' });
  assert.equal((await api.call('DELETE', `/api/pots/${spass.id}`)).status, 204);
});

test('Automatische Regel bucht fällige Termine genau einmal', async (t) => {
  const api = await startApp({ today: '2026-11-15' });
  t.after(api.close);

  const rule = await api.call('POST', '/api/recurring', {
    description: 'Miete', amount: 950, category: 'Wohnen', interval: 'monthly', day_of_month: 3, first_due: '2026-10-01', mode: 'automatic'
  });
  assert.equal(rule.status, 201);

  // Mehrfaches Laden darf nichts doppelt buchen
  await api.call('GET', '/api/summary?month=2026-11');
  await api.call('GET', '/api/recurring');
  const rows = api.db.prepare("SELECT booked_on FROM transactions WHERE description = 'Miete' ORDER BY booked_on").all();
  assert.deepEqual(rows.map((r) => r.booked_on), ['2026-10-03', '2026-11-03']);

  const recurring = (await api.call('GET', '/api/recurring')).body;
  assert.equal(recurring.rules[0].next_due, '2026-12-03');
  assert.equal(recurring.upcoming[0].due_on, '2026-12-03');

  // Zeit vergeht -> Dezember wird gebucht
  api.setToday('2026-12-04');
  await api.call('GET', '/api/recurring');
  assert.equal(api.db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE description = 'Miete'").get().n, 3);
});

test('Vorschlags-Regel: buchen und überspringen', async (t) => {
  const api = await startApp({ today: '2026-11-15' });
  t.after(api.close);

  const rule = (await api.call('POST', '/api/recurring', {
    description: 'Strom', amount: 80, category: 'Wohnen', interval: 'monthly', day_of_month: 1, first_due: '2026-10-01', mode: 'suggest'
  })).body;

  let pending = (await api.call('GET', '/api/recurring')).body.pending;
  assert.equal(pending.length, 2);
  assert.equal(api.db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n, 0);

  const booked = await api.call('POST', `/api/recurring/${rule.id}/occurrences/${pending[0].id}/book`);
  assert.equal(booked.status, 200);
  const again = await api.call('POST', `/api/recurring/${rule.id}/occurrences/${pending[0].id}/book`);
  assert.equal(again.status, 404, 'zweites Buchen muss scheitern');

  const skipped = await api.call('POST', `/api/recurring/${rule.id}/occurrences/${pending[1].id}/skip`);
  assert.equal(skipped.status, 200);

  pending = (await api.call('GET', '/api/recurring')).body.pending;
  assert.equal(pending.length, 0);
  assert.equal(api.db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n, 1);
});

test('Pausieren überspringt Termine statt sie nachzubuchen', async (t) => {
  const api = await startApp({ today: '2026-11-15' });
  t.after(api.close);

  const rule = (await api.call('POST', '/api/recurring', {
    description: 'Abo', amount: 10, category: 'Abos', interval: 'monthly', day_of_month: 20, first_due: '2026-11-01'
  })).body;
  await api.call('PATCH', `/api/recurring/${rule.id}`, { action: 'pause' });
  api.setToday('2027-02-25');
  await api.call('GET', '/api/recurring');
  const resumed = (await api.call('PATCH', `/api/recurring/${rule.id}`, { action: 'resume' })).body;
  assert.equal(resumed.next_due, '2027-03-20');
  assert.equal(api.db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n, 0);
});

test('Backup und Wiederherstellung ergeben denselben Datenbestand', async (t) => {
  const api = await startApp();
  t.after(api.close);

  const pot = (await api.call('POST', '/api/pots', { name: 'Notgroschen' })).body;
  await api.call('POST', '/api/transactions', { kind: 'expense', amount: 200, category: 'Sparen', booked_on: '2026-11-02', pot_id: pot.id, description: 'Rate' });
  await api.call('POST', '/api/budgets', { category: 'Lebensmittel', amount: 400 });
  await api.call('POST', '/api/goals', { name: 'Fahrrad', target: 800 });
  await api.call('POST', '/api/recurring', { description: 'Miete', amount: 950, category: 'Wohnen', day_of_month: 3, first_due: '2026-11-01' });

  const backup = (await api.call('GET', '/api/backup')).body;
  assert.equal(backup.app, 'hauskontor');

  // Daten verändern, dann Backup einspielen
  await api.call('POST', '/api/transactions', { kind: 'income', amount: 1, category: 'Gehalt', booked_on: '2026-11-09' });
  const restored = await api.call('POST', '/api/restore', backup);
  assert.equal(restored.status, 200);

  const after = (await api.call('GET', '/api/backup')).body;
  for (const key of ['transactions', 'budgets', 'savings_goals', 'savings_pots', 'pot_movements', 'recurring_rules', 'recurring_occurrences']) {
    assert.deepEqual(after[key], backup[key], key);
  }

  const broken = await api.call('POST', '/api/restore', { foo: 1 });
  assert.equal(broken.status, 400);
});

test('Basic Auth schützt alles außer dem Healthcheck', async (t) => {
  const api = await startApp({ auth: { user: 'tobi', password: 'geheim' } });
  t.after(api.close);

  assert.equal((await api.call('GET', '/api/health')).status, 200);
  assert.equal((await api.call('GET', '/api/summary')).status, 401);
  const wrong = 'Basic ' + Buffer.from('tobi:falsch').toString('base64');
  assert.equal((await api.call('GET', '/api/summary', undefined, { Authorization: wrong })).status, 401);
  const right = 'Basic ' + Buffer.from('tobi:geheim').toString('base64');
  assert.equal((await api.call('GET', '/api/summary', undefined, { Authorization: right })).status, 200);
});
