'use strict';

/**
 * Feste Kategorien der App.
 *
 * Eigene Kategorien ergänzen: einfach hier eintragen und den Server neu starten.
 * Optional in public/js/utils.js (CATEGORY_ICONS) ein Symbol dafür hinterlegen.
 *
 * "Sparen" ist eine besondere Ausgabenkategorie: Sie verringert den
 * Überschuss, wird in der Übersicht aber getrennt von normalen Ausgaben gezeigt.
 */
const SAVINGS_CATEGORY = 'Sparen';

const CATEGORIES = Object.freeze({
  income: ['Gehalt', 'Kindergeld', 'Sonstige Einnahmen'],
  expense: [
    'Wohnen',
    'Lebensmittel',
    'Mobilität',
    'Freizeit',
    'Versicherungen',
    'Gesundheit',
    'Haushalt',
    'Abos',
    SAVINGS_CATEGORY,
    'Sonstiges'
  ]
});

module.exports = { CATEGORIES, SAVINGS_CATEGORY };
