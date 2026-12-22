// Spartöpfe (virtuelle Unterkonten), Umbuchungen, letzte Bewegungen und Sparziele.

import { state, reload } from './state.js';
import { post, patch, del } from './api.js';
import { attempt, confirmAction, onSubmit, openDialog, closeDialog, toast } from './ui.js';
import {
  $, $$, eur, signedEur, html, element, icon, parseEuro, centsToInput, formatDate, fillSelect, barWidth, todayISO
} from './utils.js';

// ---------- Setup ----------

export function setupSavings() {
  $('#addPotBtn').addEventListener('click', () => {
    $('#potForm').reset();
    openDialog('potDialog');
  });
  onSubmit($('#potForm'), async () => {
    const targetText = $('#potTarget').value.trim();
    const target = targetText ? parseEuro(targetText) : 0;
    if (Number.isNaN(target)) return toast('Bitte einen gültigen Zielbetrag eingeben.', 'error');
    await attempt(async () => {
      await post('/api/pots', {
        name: $('#potName').value,
        color: $('input[name="potColor"]:checked').value,
        target
      });
      closeDialog('potDialog');
      await reload();
    }, 'Spartopf angelegt');
  });

  onSubmit($('#potActionForm'), async () => {
    const amount = parseEuro($('#potActionAmount').value);
    if (!(amount > 0)) return toast('Bitte einen gültigen Betrag eingeben.', 'error');
    const type = $('input[name="potActionType"]:checked').value;
    await attempt(async () => {
      await post(`/api/pots/${$('#potActionId').value}/movements`, {
        amount,
        type,
        description: $('#potActionNote').value,
        booked_on: $('#potActionDate').value
      });
      closeDialog('potActionDialog');
      await reload();
    }, type === 'Einzahlung' ? 'Eingezahlt' : 'Entnommen');
  });

  $('#transferPotBtn').addEventListener('click', () => {
    if ((state.summary.pots || []).length < 2) {
      toast('Lege mindestens zwei Spartöpfe an, um umzubuchen.', 'error');
      return;
    }
    $('#transferAmount').value = '';
    $('#transferDate').value = todayISO();
    const [first, second] = state.summary.pots;
    $('#transferFrom').value = String(first.id);
    $('#transferTo').value = String(second.id);
    openDialog('transferDialog');
  });
  onSubmit($('#transferForm'), async () => {
    const amount = parseEuro($('#transferAmount').value);
    if (!(amount > 0)) return toast('Bitte einen gültigen Betrag eingeben.', 'error');
    await attempt(async () => {
      await post('/api/pot-transfers', {
        from_id: $('#transferFrom').value,
        to_id: $('#transferTo').value,
        amount,
        booked_on: $('#transferDate').value
      });
      closeDialog('transferDialog');
      await reload();
    }, 'Umgebucht');
  });

  $('#addGoalBtn').addEventListener('click', () => {
    $('#goalForm').reset();
    openDialog('goalDialog');
  });
  onSubmit($('#goalForm'), async () => {
    const target = parseEuro($('#goalTarget').value);
    if (!(target > 0)) return toast('Bitte einen gültigen Zielbetrag eingeben.', 'error');
    await attempt(async () => {
      await post('/api/goals', { name: $('#goalName').value, target });
      closeDialog('goalDialog');
      await reload();
    }, 'Sparziel angelegt');
  });
}

function openPotAction(pot, type) {
  $('#potActionId').value = pot.id;
  $('#potActionTitle').textContent = pot.name;
  $$('input[name="potActionType"]').forEach((r) => (r.checked = r.value === type));
  $('#potActionAmount').value = '';
  $('#potActionDate').value = todayISO();
  $('#potActionNote').value = '';
  openDialog('potActionDialog');
}

// ---------- Darstellung ----------

export function renderSavings() {
  renderPots();
  renderMovements();
  renderGoals();
}

function renderPots() {
  const pots = state.summary.pots || [];
  $('#potTotal').textContent = eur(pots.reduce((n, p) => n + p.balance_cents, 0));

  const options = pots.map((p) => ({ value: String(p.id), label: `${p.name} · ${eur(p.balance_cents)}` }));
  fillSelect($('#transferFrom'), options);
  fillSelect($('#transferTo'), options);

  const root = $('#potsList');
  if (!pots.length) {
    root.innerHTML = html`<div class="card empty-card"><p class="empty">Noch keine Spartöpfe. Lege zum Beispiel „Urlaub“, „Anschaffungen“ oder „Notgroschen“ an.</p></div>`;
    return;
  }

  root.replaceChildren(
    ...pots.map((p) => {
      const pct = p.target_cents ? Math.round((p.balance_cents / p.target_cents) * 100) : 0;
      const card = element(html`
        <article class="pot" style="--pot:${/^#[0-9a-f]{6}$/i.test(p.color) ? p.color : '#20b996'}">
          <div class="pot-head">
            <span class="pot-name">${p.name}</span>
            <button class="icon-button tiny" type="button" data-act="delete" aria-label="Spartopf löschen">${icon('trash-2')}</button>
          </div>
          <strong class="pot-balance">${eur(p.balance_cents)}</strong>
          ${p.target_cents
            ? html`<div class="progress"><span style="width:${barWidth(p.balance_cents, p.target_cents)}%"></span></div>
                   <small>${pct} % von ${eur(p.target_cents)}</small>`
            : html`<small>ohne festes Ziel</small>`}
          <div class="pot-actions">
            <button class="button soft small" type="button" data-act="in">Einzahlen</button>
            <button class="button ghost small" type="button" data-act="out">Entnehmen</button>
          </div>
        </article>`);
      card.querySelector('[data-act=in]').addEventListener('click', () => openPotAction(p, 'Einzahlung'));
      card.querySelector('[data-act=out]').addEventListener('click', () => openPotAction(p, 'Entnahme'));
      card.querySelector('[data-act=delete]').addEventListener('click', async () => {
        if (!(await confirmAction(`Spartopf „${p.name}“ löschen? Das geht nur, wenn er leer ist.`, { confirmLabel: 'Löschen' }))) return;
        await attempt(async () => {
          await del(`/api/pots/${p.id}`);
          await reload();
        }, 'Spartopf gelöscht');
      });
      return card;
    })
  );
}

function renderMovements() {
  const movements = state.summary.movements || [];
  $('#movementsPanel').hidden = !movements.length;
  $('#movementsList').innerHTML = html`${movements.map(
    (m) => html`
      <div class="row">
        <span class="dot" style="--pot:${/^#[0-9a-f]{6}$/i.test(m.pot_color || '') ? m.pot_color : '#20b996'}"></span>
        <div class="row-main">
          <strong>${m.pot_name}</strong>
          <small class="truncate">${m.movement_type}${m.description && m.description !== m.movement_type ? ` · ${m.description}` : ''} · ${formatDate(m.booked_on)}</small>
        </div>
        <span class="amount ${m.amount_cents > 0 ? 'positive' : ''}">${signedEur(m.amount_cents)}</span>
      </div>`
  )}`;
}

function renderGoals() {
  const root = $('#goalsList');
  const goals = state.summary.goals || [];
  if (!goals.length) {
    root.innerHTML = html`<p class="empty">Noch keine Sparziele. Ein Sparziel ist ein einfacher Fortschrittsbalken – unabhängig von deinen Buchungen.</p>`;
    return;
  }
  root.replaceChildren(
    ...goals.map((g) => {
      const pct = Math.round((g.current_cents / g.target_cents) * 100);
      const row = element(html`
        <div class="row">
          <span class="row-icon">${icon('target')}</span>
          <div class="row-main">
            <div class="row-line"><strong>${g.name}</strong><span class="amount">${pct} %</span></div>
            <div class="progress"><span style="width:${barWidth(g.current_cents, g.target_cents)}%"></span></div>
            <small>${eur(g.current_cents)} von ${eur(g.target_cents)}${g.current_cents < g.target_cents ? ` · noch ${eur(g.target_cents - g.current_cents)}` : ' · geschafft 🎉'}</small>
            <label class="goal-current">
              <span>Stand</span>
              <input type="text" inputmode="decimal" value="${centsToInput(g.current_cents)}" aria-label="Aktueller Sparstand in Euro">
              <span>€</span>
            </label>
          </div>
          <button class="icon-button tiny" type="button" aria-label="Sparziel löschen">${icon('trash-2')}</button>
        </div>`);
      const input = row.querySelector('input');
      input.addEventListener('change', async () => {
        const current = parseEuro(input.value || '0');
        if (Number.isNaN(current) || current < 0) {
          toast('Bitte einen gültigen Betrag eingeben.', 'error');
          input.value = centsToInput(g.current_cents);
          return;
        }
        await attempt(async () => {
          await patch(`/api/goals/${g.id}`, { current });
          await reload();
        }, 'Sparstand aktualisiert');
      });
      row.querySelector('button').addEventListener('click', async () => {
        if (!(await confirmAction(`Sparziel „${g.name}“ löschen?`, { confirmLabel: 'Löschen' }))) return;
        await attempt(async () => {
          await del(`/api/goals/${g.id}`);
          await reload();
        }, 'Sparziel gelöscht');
      });
      return row;
    })
  );
}
