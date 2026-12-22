'use strict';

/** Beispieldaten für die Demo – immer passend zum aktuellen Monat. */
function seedDemo(call) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const month = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  const today = now.getDate();
  // Tag im aktuellen Monat, aber nie in der Zukunft
  const day = (d) => `${month}-${pad(Math.min(d, today))}`;

  const pots = [
    ['Urlaub', '#20b996', 2500],
    ['Anschaffungen', '#5b8def', 1200],
    ['Notgroschen', '#e8b03f', 0],
    ['Spaß', '#e86fb0', 0]
  ].map(([name, color, target]) => call('POST', '/api/pots', { name, color, target }).body.id);

  const tx = (kind, amount, category, d, description = '', pot_id = null) =>
    call('POST', '/api/transactions', { kind, amount, category, booked_on: day(d), description, pot_id });

  tx('income', 3420, 'Gehalt', 1, 'Gehalt');
  tx('income', 255, 'Kindergeld', 2);
  tx('expense', 400, 'Sparen', 1, 'Sparrate Urlaub', pots[0]);
  tx('expense', 150, 'Sparen', 1, 'Sparrate', pots[1]);
  tx('expense', 300, 'Sparen', 1, '', pots[2]);
  tx('expense', 80, 'Sparen', 1, '', pots[3]);
  tx('expense', '86,40', 'Lebensmittel', 2, 'Wocheneinkauf');
  tx('expense', '54,90', 'Mobilität', 2, 'Tanken');
  tx('expense', '23,50', 'Freizeit', 3, 'Kino', pots[3]);
  tx('expense', '112,15', 'Lebensmittel', 3, 'Großeinkauf');
  tx('expense', '19,99', 'Haushalt', 3, 'Drogerie');
  tx('expense', '38,60', 'Gesundheit', 4, 'Apotheke');

  call('POST', '/api/budgets', { category: 'Lebensmittel', amount: 650 });
  call('POST', '/api/budgets', { category: 'Freizeit', amount: 150 });
  call('POST', '/api/budgets', { category: 'Mobilität', amount: 180 });

  const rule = (description, amount, category, interval, day_of_month, mode, first_due = `${month}-01`) =>
    call('POST', '/api/recurring', { description, amount, category, interval, day_of_month, first_due, mode });
  rule('Miete', 1180, 'Wohnen', 'monthly', 1, 'automatic');
  rule('Strom', 96, 'Wohnen', 'monthly', 1, 'suggest');
  rule('Streaming', '13,99', 'Abos', 'monthly', 15, 'automatic');
  rule('Handyvertrag', '24,99', 'Abos', 'monthly', 20, 'automatic');
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  rule('Kfz-Versicherung', 412, 'Versicherungen', 'yearly', 1, 'automatic', `${next.getFullYear()}-${pad(next.getMonth() + 1)}-01`);

  const goal = call('POST', '/api/goals', { name: 'Neues Fahrrad', target: 1400 }).body;
  call('PATCH', `/api/goals/${goal.id}`, { current: 620 });
  call('POST', '/api/pot-transfers', { from_id: pots[2], to_id: pots[0], amount: 50, booked_on: day(3) });
}

module.exports = { seedDemo };
