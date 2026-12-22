'use strict';

/**
 * Kleine Helfer zum Prüfen von Eingaben aus dem Browser.
 * Alles, was vom Client kommt, gilt als unsicher und wird hier geprüft.
 */

const MAX_EURO = 100_000_000; // 100 Mio. € – Schutz gegen Tippfehler und Unsinn

/** Fehler mit HTTP-Status. Wird vom zentralen Error-Handler in eine JSON-Antwort verwandelt. */
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const badRequest = (message) => new HttpError(400, message);
const notFound = (message) => new HttpError(404, message);
const conflict = (message) => new HttpError(409, message);

/** Wandelt eine Eingabe wie 12.5, "12,50" oder "1.234,56" in einen Euro-Zahlenwert um. */
function parseEuro(value) {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return NaN;
  let text = value.trim().replace(/\s|€/g, '');
  if (text.includes(',')) text = text.replace(/\./g, '').replace(',', '.');
  else if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(text)) text = text.replace(/\./g, ''); // "1.234" = Tausenderpunkt
  if (!/^-?\d+(\.\d+)?$/.test(text)) return NaN;
  return Number(text);
}

/**
 * Euro -> Cent als Ganzzahl. Gibt null zurück, wenn der Betrag ungültig ist.
 * Geld wird überall als ganze Cent gespeichert, damit keine Rundungsfehler
 * wie 0.1 + 0.2 = 0.30000000000000004 entstehen.
 */
function toCents(value, { allowZero = false } = {}) {
  const n = parseEuro(value);
  if (!Number.isFinite(n) || n < 0 || n > MAX_EURO) return null;
  if (n === 0 && !allowZero) return null;
  // Winziger Aufschlag gegen Gleitkomma-Reste: 1.005 * 100 = 100.49999… soll 101 Cent ergeben
  return Math.round(n * 100 * (1 + Number.EPSILON * 4));
}

/** Positive Ganzzahl-ID aus einem URL-Parameter, sonst null. */
function parseId(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Text säubern und auf eine Maximallänge kürzen. */
function cleanText(value, maxLength) {
  return String(value ?? '').trim().slice(0, maxLength);
}

module.exports = {
  HttpError,
  badRequest,
  notFound,
  conflict,
  parseEuro,
  toCents,
  parseId,
  cleanText
};
