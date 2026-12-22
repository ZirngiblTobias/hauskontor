// Einstiegspunkt der Oberfläche: lädt Daten, verbindet alle Bereiche, Monatswahl, Navigation.

import { state, setReloader } from './state.js';
import { get, post } from './api.js';
import { attempt, setupDialogs, confirmAction, toast } from './ui.js';
import { $, $$, html, formatMonth, shiftMonth, todayISO } from './utils.js';
import { renderOverview } from './overview.js';
import { setupTransactions, renderTransactions, renderPotSelect, setDefaultDate } from './transactions.js';
import { setupBudgets, renderBudgets } from './budgets.js';
import { setupRecurring, renderRecurring } from './recurring.js';
import { setupSavings, renderSavings } from './savings.js';

let lastLoad = 0;

/** Holt alle Daten für den gewählten Monat und zeichnet die komplette Oberfläche neu. */
async function load() {
  const [summary, recurring] = await Promise.all([
    get(`/api/summary?month=${encodeURIComponent(state.month)}`),
    get('/api/recurring')
  ]);
  state.summary = summary;
  state.recurring = recurring;
  lastLoad = Date.now();

  renderMonthNav();
  renderOverview();
  renderPotSelect();
  renderBudgets();
  renderRecurring();
  renderSavings();
  renderTransactions();
}

// ---------- Monatswahl ----------

function renderMonthNav() {
  const current = todayISO().slice(0, 7);
  $('#monthLabel').textContent = formatMonth(state.month);
  $('#monthPicker').value = state.month;
  $('#monthHint').textContent = state.month === current ? 'aktueller Monat' : 'Tippen, um den Monat zu wählen';
}

async function goToMonth(month) {
  if (!/^\d{4}-\d{2}$/.test(month)) return;
  state.month = month;
  setDefaultDate();
  await attempt(load);
}

function setupMonthNav() {
  $('#prevMonth').addEventListener('click', () => goToMonth(shiftMonth(state.month, -1)));
  $('#nextMonth').addEventListener('click', () => goToMonth(shiftMonth(state.month, 1)));
  $('#monthPicker').addEventListener('change', (e) => goToMonth(e.target.value));
  // Desktop-Browser: Monatsauswahl per Klick öffnen
  $('#monthPicker').addEventListener('click', (e) => e.target.showPicker?.());
}

// ---------- Farbschema ----------

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem('hauskontor-theme', theme);
  } catch {
    /* privater Modus */
  }
  updateThemeButton();
}

function updateThemeButton() {
  const dark = document.documentElement.dataset.theme === 'dark';
  $('#themeBtn use').setAttribute('href', `/icons.svg#i-${dark ? 'sun' : 'moon'}`);
  $('#themeBtn').setAttribute('aria-label', dark ? 'Helles Design' : 'Dunkles Design');
}

// ---------- Backup ----------

function setupBackup() {
  const download = () => {
    window.location.href = '/api/backup';
  };
  $('#backupBtn').addEventListener('click', download);
  $('#backupBtn2').addEventListener('click', download);
  $('#restoreBtn').addEventListener('click', () => $('#restoreFile').click());
  $('#restoreFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!(await confirmAction('Das Backup ersetzt ALLE aktuell gespeicherten Daten. Vorher am besten ein aktuelles Backup herunterladen. Fortfahren?', { confirmLabel: 'Backup einspielen' }))) return;
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      toast('Die Datei ist kein gültiges JSON-Backup.', 'error');
      return;
    }
    await attempt(async () => {
      await post('/api/restore', data);
      await load();
    }, 'Backup eingespielt');
  });
}

// ---------- Navigation unten ----------

/** Markiert in der unteren Leiste den Bereich, der gerade sichtbar ist. */
function setupNavHighlight() {
  const links = $$('.bottom-nav a');
  const setActive = (id) => links.forEach((a) => a.classList.toggle('active', a.dataset.section === id));
  const observer = new IntersectionObserver(
    (entries) => {
      const visible = entries.filter((e) => e.isIntersecting);
      if (visible.length) setActive(visible[0].target.id);
    },
    { rootMargin: '-40% 0px -55% 0px' }
  );
  links.forEach((a) => {
    const section = document.getElementById(a.dataset.section);
    if (section) observer.observe(section);
  });
}

// ---------- Start ----------

async function init() {
  updateThemeButton();
  $('#themeBtn').addEventListener('click', () =>
    applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark')
  );

  state.month = todayISO().slice(0, 7);
  state.categories = await get('/api/categories');
  setReloader(load);

  setupDialogs();
  setupMonthNav();
  setupTransactions();
  setupBudgets();
  setupRecurring();
  setupSavings();
  setupBackup();
  setupNavHighlight();
  setDefaultDate();

  await load();

  // Die iPhone-App bleibt oft tagelang im Hintergrund offen. Beim Zurückkehren
  // neu laden, damit fällige Fixkosten und das heutige Datum stimmen.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastLoad > 60_000) attempt(load);
  });
}

init().catch((err) => {
  console.error(err);
  $('#main').insertAdjacentHTML(
    'afterbegin',
    String(html`<div class="card error-card"><strong>Keine Verbindung zum Server.</strong><p class="small">${err.message}</p><p class="small muted">Läuft der Server? Seite neu laden, um es erneut zu versuchen.</p></div>`)
  );
});

