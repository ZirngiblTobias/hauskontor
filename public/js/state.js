// Gemeinsamer Zustand der Oberfläche.
// Die Daten kommen immer frisch vom Server – hier liegt nur die zuletzt geladene Kopie.

export const state = {
  /** ausgewählter Monat "YYYY-MM" */
  month: '',
  /** { income: [...], expense: [...] } */
  categories: { income: [], expense: [] },
  /** Antwort von GET /api/summary */
  summary: null,
  /** Antwort von GET /api/recurring */
  recurring: { rules: [], pending: [], upcoming: [], forecastTotalCents: 0 }
};

let reloader = async () => {};

/** main.js registriert hier die Funktion, die alles neu lädt und zeichnet. */
export function setReloader(fn) {
  reloader = fn;
}

/** Nach jeder Änderung aufrufen: lädt alle Daten neu und zeichnet die Oberfläche. */
export const reload = () => reloader();
