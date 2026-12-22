// Übersicht oben: Überschuss, Kennzahlen und "Ausgaben nach Kategorie".

import { state } from './state.js';
import { $, eur, html, categoryIcon, barWidth } from './utils.js';

const SAVINGS = 'Sparen';

export function renderOverview() {
  const { income, expenses, savings, remaining } = state.summary.totals;

  $('#remaining').textContent = eur(remaining);
  $('#remaining').classList.toggle('negative', remaining < 0);
  $('#incomeTotal').textContent = eur(income);
  $('#expenseTotal').textContent = eur(expenses);
  $('#savingsTotal').textContent = eur(savings);

  const rate = income ? (savings / income) * 100 : 0;
  $('#savingsRate').textContent = `${rate.toLocaleString('de-DE', { maximumFractionDigits: 1 })} % gespart`;

  $('#balanceNote').textContent =
    remaining < 0
      ? 'Mehr ausgegeben als eingenommen'
      : income === 0
        ? 'Noch keine Einnahmen in diesem Monat'
        : 'Einnahmen minus Ausgaben und Sparen';

  // Balken: Anteil von Ausgaben und Sparen an den Einnahmen
  const base = Math.max(income, expenses + savings);
  $('#barExpenses').style.width = `${barWidth(expenses, base)}%`;
  $('#barSavings').style.width = `${barWidth(savings, base)}%`;

  renderCategoryBreakdown();
}

function renderCategoryBreakdown() {
  const root = $('#categoryBreakdown');
  const rows = state.summary.byCategory
    .filter((x) => x.kind === 'expense' && x.category !== SAVINGS)
    .sort((a, b) => b.total - a.total);

  if (!rows.length) {
    root.innerHTML = html`<p class="empty">Noch keine Ausgaben in diesem Monat.</p>`;
    return;
  }

  const total = rows.reduce((s, x) => s + x.total, 0);
  const max = rows[0].total;
  root.innerHTML = html`${rows.map(
    (r) => html`
      <div class="row">
        <span class="row-icon">${categoryIcon(r.category)}</span>
        <div class="row-main">
          <div class="row-line"><strong>${r.category}</strong><span class="amount">${eur(r.total)}</span></div>
          <div class="progress"><span style="width:${barWidth(r.total, max)}%"></span></div>
          <small>${Math.round((r.total / total) * 100)} % der Ausgaben</small>
        </div>
      </div>`
  )}`;
}
