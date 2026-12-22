// Neue Buchung erfassen, Buchungsliste mit Filtern, CSV-Export.

import { state, reload } from './state.js';
import { post, del } from './api.js';
import { attempt, confirmAction, onSubmit, toast } from './ui.js';
import {
  $, $$, eur, html, element, icon, parseEuro, formatDay, categoryIcon, fillSelect, todayISO
} from './utils.js';

const SAVINGS = 'Sparen';

const chosenKind = () => $('input[name="kind"]:checked').value;

// ---------- Formular ----------

/** Kategorien passend zur gewählten Art (Einnahme/Ausgabe) anzeigen. */
function updateCategoryOptions() {
  fillSelect($('#category'), state.categories[chosenKind()] || []);
  updatePotField();
}

/** Spartopf-Feld nur bei Ausgaben zeigen und den Hinweistext anpassen. */
function updatePotField() {
  const isExpense = chosenKind() === 'expense';
  $('#potField').hidden = !isExpense || !(state.summary?.pots || []).length;
  $('#potHint').textContent =
    $('#category').value === SAVINGS
      ? 'Die Sparbuchung erhöht den gewählten Topf.'
      : 'Eine zugeordnete Ausgabe wird aus dem Topf bezahlt.';
}

/** Spartopf-Auswahl mit aktuellen Töpfen füllen. */
export function renderPotSelect() {
  fillSelect($('#transactionPot'), [
    { value: '', label: 'Keinem Spartopf zuordnen' },
    ...(state.summary.pots || []).map((p) => ({ value: String(p.id), label: `${p.name} · ${eur(p.balance_cents)}` }))
  ]);
  updatePotField();
}

/** Standarddatum: heute – oder der 1., wenn ein anderer Monat angezeigt wird. */
export function setDefaultDate() {
  const today = todayISO();
  $('#bookedOn').value = today.startsWith(state.month) ? today : `${state.month}-01`;
}

export function setupTransactions() {
  $$('input[name="kind"]').forEach((el) => el.addEventListener('change', updateCategoryOptions));
  $('#category').addEventListener('change', updatePotField);
  updateCategoryOptions();

  onSubmit($('#transactionForm'), async (form) => {
    const amount = parseEuro(form.amount.value);
    if (!(amount > 0)) {
      toast('Bitte einen gültigen Betrag eingeben, z. B. 12,50.', 'error');
      form.amount.focus();
      return;
    }
    const ok = await attempt(async () => {
      await post('/api/transactions', {
        kind: chosenKind(),
        amount,
        category: form.category.value,
        description: form.description.value,
        booked_on: form.booked_on.value,
        pot_id: $('#transactionPot').value || null
      });
      await reload();
    }, 'Buchung gespeichert');
    if (ok) {
      form.amount.value = '';
      form.description.value = '';
      $('#transactionPot').value = '';
    }
  });

  // Filter
  $('#transactionSearch').addEventListener('input', renderTransactions);
  $('#transactionType').addEventListener('change', renderTransactions);
  $('#transactionCategory').addEventListener('change', renderTransactions);
  $('#exportCsvBtn').addEventListener('click', exportCSV);

  const all = [...new Set([...state.categories.income, ...state.categories.expense])].sort((a, b) => a.localeCompare(b, 'de'));
  fillSelect($('#transactionCategory'), [{ value: '', label: 'Alle' }, ...all]);
}

// ---------- Liste ----------

function filteredTransactions() {
  const needle = $('#transactionSearch').value.trim().toLocaleLowerCase('de-DE');
  const kind = $('#transactionType').value;
  const category = $('#transactionCategory').value;
  return (state.summary.transactions || []).filter((t) => {
    if (kind !== 'all' && t.kind !== kind) return false;
    if (category && t.category !== category) return false;
    if (needle) {
      const haystack = [t.description, t.category, t.booked_on, t.kind === 'income' ? 'einnahme' : 'ausgabe']
        .join(' ')
        .toLocaleLowerCase('de-DE');
      if (!haystack.includes(needle)) return false;
    }
    return true;
  });
}

export function renderTransactions() {
  const root = $('#transactionsList');
  const all = state.summary.transactions || [];
  const rows = filteredTransactions();

  $('#txCount').textContent = rows.length;
  $('#transactionFilterSummary').textContent =
    rows.length === all.length ? `${all.length} Buchung${all.length === 1 ? '' : 'en'}` : `${rows.length} von ${all.length} Buchungen`;

  if (!all.length) {
    root.innerHTML = html`<div class="card"><p class="empty">Noch keine Buchungen in diesem Monat.<br>Die erste ist schnell eingetragen.</p></div>`;
    return;
  }
  if (!rows.length) {
    root.innerHTML = html`<div class="card"><p class="empty">Keine Buchung passt zu den Filtern.</p></div>`;
    return;
  }

  // Nach Tag gruppieren (Liste ist bereits absteigend sortiert)
  const groups = new Map();
  for (const t of rows) {
    if (!groups.has(t.booked_on)) groups.set(t.booked_on, []);
    groups.get(t.booked_on).push(t);
  }

  const pots = new Map((state.summary.pots || []).map((p) => [p.id, p]));
  root.replaceChildren(
    ...[...groups].map(([day, items]) => {
      const daySum = items.reduce((s, t) => s + (t.kind === 'income' ? t.amount_cents : -t.amount_cents), 0);
      const group = element(html`
        <div class="group">
          <div class="group-head"><span>${formatDay(day)}</span><span>${daySum < 0 ? '−' : '+'}${eur(Math.abs(daySum))}</span></div>
          <div class="card list"></div>
        </div>`);
      const list = group.querySelector('.list');
      for (const t of items) list.append(transactionRow(t, pots.get(t.pot_id)));
      return group;
    })
  );
}

function transactionRow(t, pot) {
  const isIncome = t.kind === 'income';
  const meta = [t.description, pot ? `Topf: ${pot.name}` : null].filter(Boolean).join(' · ');
  const row = element(html`
    <div class="row">
      <span class="row-icon">${categoryIcon(t.category)}</span>
      <div class="row-main">
        <strong>${t.category}</strong>
        ${meta ? html`<small class="truncate">${meta}</small>` : ''}
      </div>
      <span class="amount ${isIncome ? 'positive' : ''}">${isIncome ? '+' : '−'}${eur(t.amount_cents)}</span>
      <button class="icon-button tiny" type="button" aria-label="Buchung löschen">${icon('trash-2')}</button>
    </div>`);
  row.querySelector('button').addEventListener('click', async () => {
    const hint = t.pot_id ? ' Die zugehörige Spartopf-Bewegung wird ebenfalls entfernt.' : '';
    if (!(await confirmAction(`Buchung „${t.category} · ${eur(t.amount_cents)}“ löschen?${hint}`, { confirmLabel: 'Löschen' }))) return;
    await attempt(async () => {
      await del(`/api/transactions/${t.id}`);
      await reload();
    }, 'Buchung gelöscht');
  });
  return row;
}

// ---------- CSV-Export ----------

function exportCSV() {
  const rows = filteredTransactions();
  if (!rows.length) {
    toast('Es gibt keine Buchungen zum Exportieren.', 'error');
    return;
  }
  const pots = new Map((state.summary.pots || []).map((p) => [p.id, p.name]));
  // Zellen in Anführungszeichen; Formeln (=, +, -, @) entschärfen, damit Excel nichts ausführt.
  const cell = (value) => {
    let text = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const header = ['Datum', 'Art', 'Kategorie', 'Notiz', 'Betrag (EUR)', 'Spartopf'];
  const lines = rows.map((t) => [
    t.booked_on,
    t.kind === 'income' ? 'Einnahme' : 'Ausgabe',
    t.category,
    t.description,
    (t.amount_cents / 100).toFixed(2).replace('.', ','),
    pots.get(t.pot_id) || ''
  ]);
  // ﻿ (BOM) sorgt dafür, dass Excel Umlaute korrekt erkennt; Semikolon = deutsches Excel.
  const csv = '﻿' + [header, ...lines].map((r) => r.map(cell).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `hauskontor-${state.month}.csv` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
