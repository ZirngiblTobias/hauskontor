'use strict';

/**
 * Spartöpfe = virtuelle Unterkonten für dein Spargeld.
 *
 *   POST   /api/pots                 – Topf anlegen
 *   DELETE /api/pots/:id             – Topf löschen (nur wenn leer)
 *   POST   /api/pots/:id/movements   – Einzahlung oder Entnahme
 *   POST   /api/pot-transfers        – Geld von Topf A nach Topf B schieben
 *
 * Das Guthaben eines Topfs wird nie gespeichert, sondern immer als Summe
 * seiner Bewegungen (pot_movements) berechnet. So kann es nie "auseinanderlaufen".
 * Bewegungen hier sind reine Umverteilungen und keine Einnahmen/Ausgaben.
 */

const crypto = require('node:crypto');
const express = require('express');
const { validDate } = require('../recurrence');
const { potBalance } = require('../db');
const { badRequest, conflict, toCents, parseId, cleanText } = require('../validation');

const DEFAULT_COLOR = '#54d8b2';

function potRoutes({ db }) {
  const router = express.Router();
  const potExists = db.prepare('SELECT 1 FROM savings_pots WHERE id = ?');
  const insertPot = db.prepare('INSERT INTO savings_pots(name, color, target_cents) VALUES (?, ?, ?)');
  const getPot = db.prepare('SELECT * FROM savings_pots WHERE id = ?');
  const deletePot = db.prepare('DELETE FROM savings_pots WHERE id = ?');
  const insertMovement = db.prepare(`
    INSERT INTO pot_movements(pot_id, amount_cents, movement_type, description, booked_on)
    VALUES (?, ?, ?, ?, ?)
  `);

  router.post('/', (req, res) => {
    const { name, color = DEFAULT_COLOR, target = 0 } = req.body || {};
    const cleanName = cleanText(name, 60);
    const targetCents = target === '' || target === null ? 0 : toCents(target, { allowZero: true });
    if (!cleanName || targetCents === null) throw badRequest('Bitte einen Namen und einen gültigen Zielbetrag angeben.');
    const safeColor = /^#[0-9a-fA-F]{6}$/.test(color) ? color : DEFAULT_COLOR;
    const info = insertPot.run(cleanName, safeColor, targetCents);
    res.status(201).json(getPot.get(info.lastInsertRowid));
  });

  router.delete('/:id', (req, res) => {
    const id = parseId(req.params.id);
    if (potBalance(db, id) !== 0) {
      throw conflict('Der Spartopf hat noch Guthaben. Verschiebe oder entnimm das Geld zuerst.');
    }
    deletePot.run(id);
    res.status(204).end();
  });

  router.post('/:id/movements', (req, res) => {
    const id = parseId(req.params.id);
    const { amount, type, description = '', booked_on: bookedOn } = req.body || {};
    const cents = toCents(amount);
    if (!id || !potExists.get(id) || cents === null || !['Einzahlung', 'Entnahme'].includes(type) || !validDate(bookedOn)) {
      throw badRequest('Bitte Betrag, Art und Datum prüfen.');
    }
    const signed = type === 'Einzahlung' ? cents : -cents;
    db.transaction(() => {
      if (signed < 0 && potBalance(db, id) + signed < 0) throw badRequest('Der Spartopf hat nicht genug Guthaben.');
      insertMovement.run(id, signed, type, cleanText(description, 180), bookedOn);
    })();
    res.status(201).json({ ok: true });
  });

  return router;
}

function transferRoutes({ db }) {
  const router = express.Router();
  const potExists = db.prepare('SELECT 1 FROM savings_pots WHERE id = ?');
  const insertTransferLeg = db.prepare(`
    INSERT INTO pot_movements(pot_id, amount_cents, movement_type, description, booked_on, transfer_key)
    VALUES (?, ?, 'Umbuchung', ?, ?, ?)
  `);

  router.post('/', (req, res) => {
    const { from_id, to_id, amount, booked_on: bookedOn, description } = req.body || {};
    const from = parseId(from_id);
    const to = parseId(to_id);
    const cents = toCents(amount);
    if (!from || !to || from === to || cents === null || !validDate(bookedOn) || !potExists.get(from) || !potExists.get(to)) {
      throw badRequest('Bitte zwei unterschiedliche Spartöpfe, Betrag und Datum prüfen.');
    }
    const note = cleanText(description, 180) || 'Umbuchung zwischen Spartöpfen';
    // Beide Hälften der Umbuchung tragen denselben transfer_key und entstehen
    // gemeinsam in einer Transaktion: entweder beide oder keine.
    db.transaction(() => {
      if (potBalance(db, from) < cents) throw badRequest('Im Ausgangstopf ist nicht genug Guthaben.');
      const key = `transfer-${crypto.randomUUID()}`;
      insertTransferLeg.run(from, -cents, note, bookedOn, key);
      insertTransferLeg.run(to, cents, note, bookedOn, key);
    })();
    res.json({ ok: true });
  });

  return router;
}

module.exports = { potRoutes, transferRoutes };
