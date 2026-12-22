// Einstiegspunkt der Browser-Demo (wird von demo/build.mjs gebündelt).
// 1. SQLite (WebAssembly) starten  2. echten Server-Code laden  3. fetch('/api/…') umleiten  4. App starten

import initSqlJs from 'sql.js/dist/sql-wasm-browser.js';
import wasmBinary from 'sql.js/dist/sql-wasm-browser.wasm';
import Database from 'better-sqlite3';
import { createDemoServer } from './server.js';
import { seedDemo } from './seed.js';

const STORAGE_KEY = 'hauskontor-demo-db-v1';

function loadSaved() {
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    if (!text) return null;
    return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

let saveTimer = null;
function scheduleSave(db) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      const bytes = db.export();
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      localStorage.setItem(STORAGE_KEY, btoa(binary));
    } catch {
      /* kein localStorage verfügbar – Demo läuft trotzdem, nur ohne Speichern */
    }
  }, 300);
}

function showToast(message) {
  const box = document.createElement('div');
  box.className = 'toast show';
  box.textContent = message;
  document.getElementById('toasts').append(box);
  setTimeout(() => box.remove(), 4000);
}

async function start() {
  const SQL = await initSqlJs({ wasmBinary });
  const saved = loadSaved();
  Database.configure(SQL, saved);

  let server;
  try {
    server = createDemoServer();
  } catch (err) {
    console.warn('Gespeicherte Demo-Daten unbrauchbar, starte neu.', err);
    Database.configure(SQL, null);
    server = createDemoServer();
  }

  const call = (method, url, body) => server.handle(method, url, body);
  if (!saved) seedDemo(call);
  server.db.onChange = () => scheduleSave(server.db);
  scheduleSave(server.db);

  // fetch für /api/… auf den Demo-Server umleiten
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const path = new URL(url, location.href).pathname;
    if (!path.startsWith('/api/')) return realFetch(input, init);
    const method = (init.method || 'GET').toUpperCase();
    const body = init.body ? JSON.parse(init.body) : undefined;
    const result = call(method, url, body);
    if (result.status === 204) return new Response(null, { status: 204 });
    return new Response(JSON.stringify(result.body), { status: result.status, headers: { 'Content-Type': 'application/json' } });
  };

  // Downloads sind in der Vorschau gesperrt – Backup und CSV abfangen
  document.addEventListener(
    'click',
    (e) => {
      if (e.target.closest('#backupBtn, #backupBtn2, #exportCsvBtn, #restoreBtn')) {
        e.stopPropagation();
        e.preventDefault();
        showToast('In der Demo deaktiviert – auf deinem Server funktionieren Export und Import.');
      }
    },
    true
  );

  document.getElementById('demoReset')?.addEventListener('click', () => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* egal */
    }
    location.reload();
  });

  await import('../public/js/main.js');
}

start().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML(
    'afterbegin',
    '<p style="padding:16px;color:#cc3f4a;font-family:sans-serif">Die Demo konnte nicht gestartet werden.</p>'
  );
});
