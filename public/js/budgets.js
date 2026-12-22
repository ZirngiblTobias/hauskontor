// Budgets: Monatslimit pro Ausgabenkategorie mit Fortschrittsbalken.

import { state, reload } from './state.js';
import { post, del } from './api.js';
import { attempt, confirmAction, onSubmit, openDialog, closeDialog, toast } from './ui.js';
import { $, eur, html, element, icon, parseEuro, categoryIcon, fillSelect, barWidth } from './utils.js';

export function setupBudgets() {
  fillSelect($('#budgetCategory'), state.categories.expense.filter((c) => c !== 'Sparen'));
  $('#addBudgetBtn').addEventListener('click', () => {
    $('#budgetAmount').value = '';
    openDialog('budgetDialog');
  });
  onSubmit($('#budgetForm'), async () => {
    const amount = parseEuro($('#budgetAmount').value);
    if (!(amount > 0)) return toast('Bitte einen gültigen Betrag eingeben.', 'error');
    await attempt(async () => {
      await post('/api/budgets', { category: $('#budgetCategory').value, amount });
      closeDialog('budgetDialog');
      await reload();
    }, 'Budget gespeichert');
  });
}

export function renderBudgets() {
  const root = $('#budgetsList');
  const { budgets, byCategory } = state.summary;
  if (!budgets.length) {
    root.innerHTML = html`<p class="empty">Noch keine Budgets. Lege ein Monatslimit für eine Kategorie fest, z. B. 400 € für Lebensmittel.</p>`;
    return;
  }

  root.replaceChildren(
    ...budgets.map((b) => {
      const spent = byCategory.filter((x) => x.kind === 'expense' && x.category === b.category).reduce((s, x) => s + x.total, 0);
      const pct = b.amount_cents ? Math.round((spent / b.amount_cents) * 100) : 0;
      const over = spent > b.amount_cents;
      const left = b.amount_cents - spent;
      const tone = over ? 'over' : pct >= 85 ? 'warn' : '';
      const row = element(html`
        <div class="row">
          <span class="row-icon">${categoryIcon(b.category)}</span>
          <div class="row-main">
            <div class="row-line"><strong>${b.category}</strong><span class="amount">${eur(spent)}</span></div>
            <div class="progress ${tone}"><span style="width:${barWidth(spent, b.amount_cents)}%"></span></div>
            <small class="${over ? 'negative' : ''}">${over ? `${eur(-left)} über ${eur(b.amount_cents)}` : `${pct} % von ${eur(b.amount_cents)} · noch ${eur(left)}`}</small>
          </div>
          <button class="icon-button tiny" type="button" aria-label="Budget löschen">${icon('trash-2')}</button>
        </div>`);
      row.querySelector('button').addEventListener('click', async () => {
        if (!(await confirmAction(`Budget für ${b.category} löschen?`, { confirmLabel: 'Löschen' }))) return;
        await attempt(async () => {
          await del(`/api/budgets/${b.id}`);
          await reload();
        }, 'Budget gelöscht');
      });
      return row;
    })
  );
}
