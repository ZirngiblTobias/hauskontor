// Kleine, allgemeine Helfer ohne Bezug zu einem bestimmten Bereich der App.

/** Kurzform für document.querySelector. */
export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

// ---------- Geld ----------

const euroFormat = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });

/** Cent -> "1.234,56 €" */
export const eur = (cents) => euroFormat.format((Number(cents) || 0) / 100);

/** Cent mit Vorzeichen: "+12,00 €" / "−12,00 €" (echtes Minuszeichen) */
export const signedEur = (cents) => (cents < 0 ? '−' : '+') + eur(Math.abs(cents));

/**
 * Nutzereingabe -> Zahl in Euro. Versteht "12,50", "12.50", "1.234,56" und "1 234,56 €".
 * Gibt NaN zurück, wenn es keine gültige Zahl ist.
 */
export function parseEuro(value) {
  let text = String(value ?? '').trim().replace(/\s|€/g, '');
  if (!text) return NaN;
  if (text.includes(',')) text = text.replace(/\./g, '').replace(',', '.');
  else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(text)) text = text.replace(/\./g, ''); // "2.000" = zweitausend, "0.500" bleibt 0,5
  return /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
}

/** Cent -> Text für ein Eingabefeld, z. B. 123450 -> "1234,50" */
export const centsToInput = (cents) => (cents / 100).toFixed(2).replace('.', ',');

// ---------- Datum ----------

const pad = (n) => String(n).padStart(2, '0');

/** Heutiges lokales Datum als "YYYY-MM-DD". */
export const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** "2026-12" um n Monate verschieben. */
export function shiftMonth(month, n) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

const at = (iso) => new Date(`${iso}T12:00:00`); // Mittag: keine Probleme mit Zeitumstellung

export const formatMonth = (month) =>
  new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' }).format(at(`${month}-15`));

export const formatDate = (iso) =>
  new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: 'short', year: 'numeric' }).format(at(iso));

export const formatDay = (iso) =>
  new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'long' }).format(at(iso));

export const dayAndMonth = (iso) => {
  const d = at(iso);
  return {
    day: new Intl.DateTimeFormat('de-DE', { day: '2-digit' }).format(d),
    month: new Intl.DateTimeFormat('de-DE', { month: 'short' }).format(d).replace('.', '')
  };
};

// ---------- HTML ----------

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (c) => ESCAPES[c]);

/** Markiert einen String als "sicheres HTML", das NICHT escaped werden soll. */
class SafeHTML {
  constructor(value) { this.value = value; }
  toString() { return this.value; }
}
export const raw = (value) => new SafeHTML(value);

/**
 * Template-Tag für HTML. Alle eingesetzten Werte werden automatisch escaped –
 * dadurch kann ein Name wie "<script>" niemals als Code ausgeführt werden.
 *
 *   html`<strong>${name}</strong>`        -> Name wird escaped
 *   html`<div>${html`<b>verschachtelt</b>`}</div>`  -> bleibt HTML
 */
export function html(strings, ...values) {
  const render = (v) => {
    if (v instanceof SafeHTML) return v.value;
    if (Array.isArray(v)) return v.map(render).join('');
    if (v === null || v === undefined || v === false) return '';
    return escapeHTML(v);
  };
  return raw(strings.reduce((out, s, i) => out + s + (i < values.length ? render(values[i]) : ''), ''));
}

/** Erzeugt ein DOM-Element aus einem html`…`-Ergebnis. */
export function element(markup) {
  const t = document.createElement('template');
  t.innerHTML = String(markup).trim();
  return t.content.firstElementChild;
}

/** SVG-Symbol aus /icons.svg */
export const icon = (name, cls = '') =>
  raw(`<svg class="${cls}" aria-hidden="true"><use href="/icons.svg#i-${name}"></use></svg>`);

// ---------- Kategorien ----------

/** Symbol pro Kategorie. Neue Kategorie? Hier ein Emoji ergänzen. */
export const CATEGORY_ICONS = {
  Wohnen: '🏠',
  Lebensmittel: '🛒',
  Mobilität: '🚗',
  Freizeit: '🎉',
  Versicherungen: '🛡️',
  Gesundheit: '💊',
  Haushalt: '🧺',
  Abos: '📺',
  Sparen: '🐷',
  Sonstiges: '📦',
  Gehalt: '💼',
  Kindergeld: '👶',
  'Sonstige Einnahmen': '💶'
};
export const categoryIcon = (category) => CATEGORY_ICONS[category] || '•';

/** Füllt ein <select> mit Optionen und behält die bisherige Auswahl, wenn möglich. */
export function fillSelect(select, options) {
  const previous = select.value;
  select.replaceChildren(
    ...options.map((opt) => {
      const { value, label } = typeof opt === 'string' ? { value: opt, label: opt } : opt;
      const o = document.createElement('option');
      o.value = value;
      o.textContent = label;
      return o;
    })
  );
  if (options.some((opt) => String(typeof opt === 'string' ? opt : opt.value) === previous)) select.value = previous;
}

/** Prozent ohne Nachkommastellen, begrenzt auf 0–100 für Balkenbreiten. */
export const barWidth = (part, whole) => (whole > 0 ? Math.max(0, Math.min(100, (part / whole) * 100)) : 0);
