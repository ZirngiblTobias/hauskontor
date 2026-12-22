// Bedienelemente, die überall gebraucht werden: Hinweise (Toasts), Dialoge, Rückfragen.

import { $, $$ } from './utils.js';

/** Kurze Meldung unten am Bildschirm. type: 'ok' | 'error' */
export function toast(message, type = 'ok') {
  const box = document.createElement('div');
  box.className = `toast toast-${type}`;
  box.textContent = message;
  $('#toasts').append(box);
  requestAnimationFrame(() => box.classList.add('show'));
  setTimeout(() => {
    box.classList.remove('show');
    box.addEventListener('transitionend', () => box.remove(), { once: true });
    setTimeout(() => box.remove(), 600); // falls transitionend nicht feuert
  }, type === 'error' ? 4500 : 2600);
}

/**
 * Führt eine asynchrone Aktion aus und zeigt Fehler als Toast an.
 * Gibt true zurück, wenn alles geklappt hat.
 */
export async function attempt(action, successMessage) {
  try {
    await action();
    if (successMessage) toast(successMessage);
    return true;
  } catch (err) {
    console.error(err);
    toast(err.message || 'Unbekannter Fehler.', 'error');
    return false;
  }
}

/**
 * Rückfrage in einem eigenen Dialog (statt window.confirm).
 * Gibt ein Promise zurück: true bei „Ja“, false bei „Abbrechen“ oder Schließen.
 *   if (!(await confirmAction('Wirklich löschen?'))) return;
 */
export function confirmAction(message, { confirmLabel = 'Ja, fortfahren', danger = true } = {}) {
  const dialog = $('#confirmDialog');
  $('#confirmText').textContent = message;
  const okButton = $('#confirmOk');
  okButton.textContent = confirmLabel;
  okButton.classList.toggle('danger-fill', danger);
  return new Promise((resolve) => {
    const finish = (result) => {
      dialog.removeEventListener('close', onClose);
      okButton.removeEventListener('click', onOk);
      if (dialog.open) dialog.close();
      resolve(result);
    };
    const onOk = () => finish(true);
    const onClose = () => finish(false);
    okButton.addEventListener('click', onOk);
    dialog.addEventListener('close', onClose);
    dialog.showModal();
  });
}

export function openDialog(id) {
  const dialog = document.getElementById(id);
  dialog.showModal();
  // Erstes Eingabefeld fokussieren – aber nicht auf Touch-Geräten, sonst springt die Tastatur sofort auf.
  if (!window.matchMedia('(pointer: coarse)').matches) dialog.querySelector('input:not([type=hidden]):not([type=radio]), select')?.focus();
}

export const closeDialog = (id) => document.getElementById(id).close();

/** Schließen-Buttons und Klick auf den abgedunkelten Hintergrund. */
export function setupDialogs() {
  $$('dialog').forEach((dialog) => {
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) dialog.close();
    });
    $$('[data-close]', dialog).forEach((btn) => btn.addEventListener('click', () => dialog.close()));
  });
}

/**
 * Formular-Submit mit Sperre gegen Doppelklicks.
 * handler bekommt das Formular und gibt ein Promise zurück.
 */
export function onSubmit(form, handler) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = form.querySelector('[type=submit]');
    if (button?.disabled) return;
    if (button) button.disabled = true;
    try {
      await handler(form);
    } finally {
      if (button) button.disabled = false;
    }
  });
}
