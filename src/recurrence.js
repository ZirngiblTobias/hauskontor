'use strict';

/**
 * Reine Datums- und Terminlogik für wiederkehrende Regeln.
 *
 * Alle Daten sind Strings im ISO-Format "YYYY-MM-DD". Solche Strings lassen
 * sich direkt vergleichen ("2026-03-01" < "2026-12-24"), deshalb rechnet der
 * Rest der App fast nur mit Strings statt mit Date-Objekten.
 *
 * Diese Datei greift weder auf die Datenbank noch auf Express zu. Dadurch
 * lässt sie sich isoliert testen (siehe test/recurrence.test.js).
 */

const INTERVALS = ['monthly', 'weekly', 'quarterly', 'yearly'];

/** Prüft, ob ein String ein echtes Kalenderdatum ist (nicht nur das Format). */
function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/** Prüft einen Monat im Format "YYYY-MM". */
function validMonth(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}$/.test(value) && validDate(`${value}-01`);
}

function dateParts(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m, d };
}

function isoDate(y, m, d) {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Letzter Tag eines Monats (Monat 1–12). */
function lastDayOfMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Addiert Tage zu einem ISO-Datum. */
function addDays(iso, days) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Springt `months` Monate weiter und setzt den Wunschtag.
 * Gibt es den Tag im Zielmonat nicht (z. B. 31. Februar), wird der letzte
 * Tag des Monats verwendet.
 */
function addMonthsDay(iso, months, day) {
  const { y, m } = dateParts(iso);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const yy = first.getUTCFullYear();
  const mm = first.getUTCMonth() + 1;
  return isoDate(yy, mm, Math.min(day, lastDayOfMonth(yy, mm)));
}

/** Erster Tag des Folgemonats, z. B. "2026-12" -> "2027-01-01". */
function nextMonthStart(month) {
  return addMonthsDay(`${month}-01`, 1, 1);
}

/**
 * Erster echter Termin einer neuen Regel.
 * - wöchentlich: genau das angegebene Datum
 * - sonst: der Abbuchungstag im Monat des angegebenen Datums
 */
function firstScheduledDate(firstDue, interval, dayOfMonth) {
  if (interval === 'weekly') return firstDue;
  const { y, m } = dateParts(firstDue);
  return isoDate(y, m, Math.min(dayOfMonth, lastDayOfMonth(y, m)));
}

/** Der Termin, der auf `due` folgt. */
function nextOccurrence(rule, due) {
  switch (rule.interval) {
    case 'weekly':
      return addDays(due, 7);
    case 'quarterly':
      return addMonthsDay(due, 3, rule.day_of_month);
    case 'yearly':
      return addMonthsDay(due, 12, rule.day_of_month);
    default:
      return addMonthsDay(due, 1, rule.day_of_month);
  }
}

/**
 * Schiebt einen Termin so lange weiter, bis er nach `todayISO` liegt –
 * ohne dabei Buchungen zu erzeugen. Wird beim Pausieren/Fortsetzen und bei
 * Terminänderungen benutzt, damit nichts massenhaft nachgebucht wird.
 */
function firstDueAfter(rule, due, todayISO) {
  let result = due;
  let guard = 0;
  while (result <= todayISO && guard++ < 5000) result = nextOccurrence(rule, result);
  if (guard >= 5000) throw new Error('Regeltermin konnte nicht in die Zukunft verschoben werden.');
  return result;
}

/** Heutiges Datum als "YYYY-MM-DD" in der eingestellten Zeitzone. */
function todayInTimeZone(timeZone = process.env.APP_TIMEZONE || 'Europe/Berlin', now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

/**
 * Vorschau der nächsten Fälligkeiten aktiver Regeln.
 * Rein lesend: es wird nichts in der Datenbank gespeichert.
 */
function buildUpcoming(rules, todayISO, days = 90, maxItems = 100) {
  const endISO = addDays(todayISO, days);
  const items = [];
  for (const rule of rules) {
    if (rule.status !== 'active') continue;
    let due = rule.next_due;
    let guard = 0;
    while (due <= endISO && guard++ < 100) {
      if (due >= todayISO) {
        items.push({
          rule_id: rule.id,
          description: rule.description,
          amount_cents: rule.amount_cents,
          category: rule.category,
          interval: rule.interval,
          mode: rule.mode,
          due_on: due
        });
      }
      due = nextOccurrence(rule, due);
    }
  }
  items.sort((a, b) => a.due_on.localeCompare(b.due_on) || a.description.localeCompare(b.description, 'de'));
  return items.slice(0, maxItems);
}

module.exports = {
  INTERVALS,
  validDate,
  validMonth,
  dateParts,
  isoDate,
  lastDayOfMonth,
  addDays,
  addMonthsDay,
  nextMonthStart,
  firstScheduledDate,
  nextOccurrence,
  firstDueAfter,
  todayInTimeZone,
  buildUpcoming
};
