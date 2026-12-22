// Wiederkehrende Ausgaben (Fixkosten): Regeln, offene Vorschläge und 90-Tage-Vorschau.

import { state, reload } from './state.js';
import { post, patch } from './api.js';
import { attempt, confirmAction, onSubmit, openDialog, closeDialog } from './ui.js';
import {
  $, eur, html, raw, element, icon, parseEuro, centsToInput, formatDate, dayAndMonth, categoryIcon, fillSelect, todayISO
} from './utils.js';

const INTERVAL_LABEL = { monthly: 'monatlich', weekly: 'wöchentlich', quarterly: 'vierteljährlich', yearly: 'jährlich' };
const STATUS_LABEL = { active: 'Aktiv', paused: 'Pausiert', ended: 'Beendet' };

// ---------- Dialog ----------

function syncIntervalFields() {
  const weekly = $('#recurringInterval').value === 'weekly';
  $('#recurringDayField').hidden = weekly;
  $('#recurringFirstDueLabel').textContent = weekly ? 'Erster Termin' : 'Startmonat';
}

function openRuleDialog(rule = null) {
  const form = $('#recurringForm');
  form.dataset.editId = rule ? rule.id : '';
  $('#recurringDialogTitle').textContent = rule ? 'Regel bearbeiten' : 'Wiederkehrende Ausgabe';
  $('#recurringDescription').value = rule ? rule.description : '';
  $('#recurringAmount').value = rule ? centsToInput(rule.amount_cents) : '';
  $('#recurringCategory').value = rule ? rule.category : 'Wohnen';
  $('#recurringInterval').value = rule ? rule.interval : 'monthly';
  $('#recurringDay').value = rule ? rule.day_of_month : 1;
  $('#recurringFirstDue').value = rule ? rule.first_due : todayISO();
  $('#recurringMode').value = rule ? rule.mode : 'automatic';
  $('#recurringMessage').textContent = '';
  syncIntervalFields();

  // Pausieren/Beenden nur beim Bearbeiten einer bestehenden Regel anbieten
  $('#ruleStatusActions').hidden = !rule;
  if (rule) {
    const active = rule.status === 'active';
    $('#ruleToggleBtn span').textContent = active ? 'Pausieren' : 'Fortsetzen';
    $('#ruleToggleBtn use').setAttribute('href', `/icons.svg#i-${active ? 'pause' : 'play'}`);
  }
  editingRule = rule;
  openDialog('recurringDialog');
}

let editingRule = null;

async function changeRuleStatus(action, message) {
  const rule = editingRule;
  if (!rule) return;
  const ok = await attempt(async () => {
    await patch(`/api/recurring/${rule.id}`, { action });
    await reload();
  }, message);
  if (ok) closeDialog('recurringDialog');
}

export function setupRecurring() {
  fillSelect($('#recurringCategory'), state.categories.expense);
  $('#addRecurringBtn').addEventListener('click', () => openRuleDialog());
  $('#recurringInterval').addEventListener('change', syncIntervalFields);
  $('#ruleToggleBtn').addEventListener('click', () => {
    const active = editingRule?.status === 'active';
    changeRuleStatus(active ? 'pause' : 'resume', active ? 'Regel pausiert' : 'Regel fortgesetzt');
  });
  $('#ruleEndBtn').addEventListener('click', async () => {
    if (!editingRule) return;
    if (!(await confirmAction(`Regel „${editingRule.description}“ endgültig beenden? Bereits gebuchte Ausgaben und offene Vorschläge bleiben erhalten.`, { confirmLabel: 'Beenden' }))) return;
    changeRuleStatus('end', 'Regel beendet');
  });

  onSubmit($('#recurringForm'), async (form) => {
    const amount = parseEuro($('#recurringAmount').value);
    if (!(amount > 0)) {
      $('#recurringMessage').textContent = 'Bitte einen gültigen Betrag eingeben.';
      return;
    }
    const payload = {
      description: $('#recurringDescription').value,
      amount,
      category: $('#recurringCategory').value,
      interval: $('#recurringInterval').value,
      day_of_month: Number($('#recurringDay').value) || 1,
      first_due: $('#recurringFirstDue').value,
      mode: $('#recurringMode').value
    };
    const id = form.dataset.editId;
    try {
      if (id) await patch(`/api/recurring/${id}`, payload);
      else await post('/api/recurring', payload);
      closeDialog('recurringDialog');
      await attempt(reload, id ? 'Regel aktualisiert' : 'Regel angelegt');
    } catch (err) {
      $('#recurringMessage').textContent = err.message;
    }
  });
}

// ---------- Darstellung ----------

export function renderRecurring() {
  renderPending();
  renderRules();
  renderForecast();
}

function renderPending() {
  const root = $('#recurringPending');
  const pending = state.recurring.pending || [];
  if (!pending.length) {
    root.replaceChildren();
    return;
  }
  const box = element(html`
    <div class="card pending">
      <p class="pending-title">${icon('calendar-clock')} ${pending.length === 1 ? '1 Vorschlag wartet' : `${pending.length} Vorschläge warten`} auf Bestätigung</p>
      <div class="list"></div>
    </div>`);
  const list = box.querySelector('.list');
  for (const o of pending) {
    const row = element(html`
      <div class="row">
        <span class="row-icon">${categoryIcon(o.category)}</span>
        <div class="row-main">
          <strong>${o.description} · ${eur(o.amount_cents)}</strong>
          <small>${o.category} · fällig am ${formatDate(o.due_on)}</small>
        </div>
        <div class="row-actions">
          <button class="button primary small" type="button" data-act="book">Buchen</button>
          <button class="icon-button tiny" type="button" data-act="skip" aria-label="Überspringen" title="Überspringen">${icon('skip-forward')}</button>
        </div>
      </div>`);
    row.querySelector('[data-act=book]').addEventListener('click', () =>
      attempt(async () => {
        await post(`/api/recurring/${o.rule_id}/occurrences/${o.id}/book`);
        await reload();
      }, 'Als Ausgabe gebucht')
    );
    row.querySelector('[data-act=skip]').addEventListener('click', async () => {
      if (!(await confirmAction(`Vorschlag „${o.description}“ vom ${formatDate(o.due_on)} überspringen? Es wird nichts gebucht.`, { confirmLabel: 'Überspringen', danger: false }))) return;
      attempt(async () => {
        await post(`/api/recurring/${o.rule_id}/occurrences/${o.id}/skip`);
        await reload();
      }, 'Übersprungen');
    });
    list.append(row);
  }
  root.replaceChildren(box);
}

function renderRules() {
  const root = $('#recurringList');
  const rules = state.recurring.rules || [];
  if (!rules.length) {
    root.innerHTML = html`<p class="empty">Noch keine Fixkosten. Lege zum Beispiel deine Miete als monatliche Regel an.</p>`;
    return;
  }
  root.replaceChildren(...rules.map(ruleRow));
}

function ruleRow(r) {
  const schedule = r.interval === 'weekly' ? 'wöchentlich' : `${INTERVAL_LABEL[r.interval]} am ${r.day_of_month}.`;
  const next = r.status === 'ended' ? 'keine weiteren Termine' : `nächster: ${formatDate(r.next_due)}`;
  const editable = r.status !== 'ended';
  const row = element(html`
    <div class="row ${r.status !== 'active' ? 'is-muted' : ''} ${editable ? 'is-tappable' : ''}" ${editable ? raw('role="button" tabindex="0"') : ''} aria-label="${editable ? `${r.description} bearbeiten` : r.description}">
      <span class="row-icon">${categoryIcon(r.category)}</span>
      <div class="row-main">
        <div class="row-line"><strong class="truncate">${r.description}</strong><span class="amount">${eur(r.amount_cents)}</span></div>
        <small>${schedule} · ${next}</small>
        <div class="badges">
          ${r.status !== 'active' ? html`<span class="badge badge-warn">${STATUS_LABEL[r.status]}</span>` : ''}
          <span class="badge ${r.mode === 'automatic' ? 'badge-accent' : ''}">${r.mode === 'automatic' ? 'automatisch' : 'mit Bestätigung'}</span>
        </div>
      </div>
      ${editable ? icon('chevron-right', 'chevron') : ''}
    </div>`);
  if (editable) {
    row.addEventListener('click', () => openRuleDialog(r));
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openRuleDialog(r);
      }
    });
  }
  return row;
}

function renderForecast() {
  const items = state.recurring.upcoming || [];
  $('#recurringForecastTotal').textContent = eur(state.recurring.forecastTotalCents || 0);
  const root = $('#recurringForecast');
  if (!items.length) {
    root.innerHTML = html`<p class="empty">In den nächsten 90 Tagen ist nichts fällig.</p>`;
    return;
  }
  root.innerHTML = html`${items.map((item) => {
    const { day, month } = dayAndMonth(item.due_on);
    return html`
      <div class="row">
        <span class="date-chip">${day}<small>${month}</small></span>
        <div class="row-main">
          <strong>${item.description}</strong>
          <small>${item.category} · ${item.mode === 'automatic' ? 'wird automatisch gebucht' : 'Vorschlag'}</small>
        </div>
        <span class="amount">${eur(item.amount_cents)}</span>
      </div>`;
  })}`;
}
