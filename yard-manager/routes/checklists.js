/**
 * routes/checklists.js — prep checklists.
 *
 * Templates (Admin edits; everyone can read):
 *   GET    /api/checklists/templates
 *   POST   /api/checklists/templates            { car_type, label }
 *   PATCH  /api/checklists/templates/:id        { label }
 *   DELETE /api/checklists/templates/:id
 *   POST   /api/checklists/templates/reorder    { car_type, ids: [..in new order..] }
 *
 * A car's checklist (any logged-in staff):
 *   GET    /api/checklists/car/:carId
 *   POST   /api/checklists/car/:carId/items     { label }    add an extra one-off step
 *   POST   /api/checklists/items/:id/toggle     { done: true|false }
 *   PATCH  /api/checklists/items/:id            { assigned_to: staffId|null }
 *   DELETE /api/checklists/items/:id            (Admin)
 *
 * Changing templates only affects cars added AFTER the change.
 */
const express = require('express');
const { db, CAR_TYPES } = require('../db/database');
const { requireRole } = require('../middleware/auth');
const { syncStatusWithChecklist } = require('../lib/checklists');

const router = express.Router();

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------
router.get('/templates', (req, res) => {
  res.json(db.prepare('SELECT * FROM checklist_templates ORDER BY car_type, sort_order, id').all());
});

router.post('/templates', requireRole('admin'), (req, res) => {
  const label = String(req.body.label || '').trim();
  if (!CAR_TYPES.includes(req.body.car_type)) return res.status(400).json({ error: 'Invalid car type' });
  if (!label) return res.status(400).json({ error: 'Step name is required' });
  const { next } = db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM checklist_templates WHERE car_type = ?')
    .get(req.body.car_type);
  const info = db
    .prepare('INSERT INTO checklist_templates (car_type, label, sort_order) VALUES (?, ?, ?)')
    .run(req.body.car_type, label, next);
  res.status(201).json({ id: info.lastInsertRowid });
});

router.patch('/templates/:id', requireRole('admin'), (req, res) => {
  const label = String(req.body.label || '').trim();
  if (!label) return res.status(400).json({ error: 'Step name is required' });
  const info = db.prepare('UPDATE checklist_templates SET label = ? WHERE id = ?').run(label, Number(req.params.id));
  if (!info.changes) return res.status(404).json({ error: 'Step not found' });
  res.json({ ok: true });
});

router.delete('/templates/:id', requireRole('admin'), (req, res) => {
  const info = db.prepare('DELETE FROM checklist_templates WHERE id = ?').run(Number(req.params.id));
  if (!info.changes) return res.status(404).json({ error: 'Step not found' });
  res.json({ ok: true });
});

router.post('/templates/reorder', requireRole('admin'), (req, res) => {
  const ids = Array.isArray(req.body.ids) ? req.body.ids.map(Number) : [];
  const upd = db.prepare('UPDATE checklist_templates SET sort_order = ? WHERE id = ? AND car_type = ?');
  db.transaction(() => ids.forEach((id, i) => upd.run(i, id, req.body.car_type)))();
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// A single car's checklist
// ---------------------------------------------------------------------------

/** Items with the names of who they're assigned to / who completed them. */
const ITEM_SELECT = `
  SELECT i.*, a.name AS assigned_name, d.name AS done_by_name
  FROM checklist_items i
  LEFT JOIN staff a ON a.id = i.assigned_to
  LEFT JOIN staff d ON d.id = i.done_by
`;

function getItem(id) {
  return db.prepare(`${ITEM_SELECT} WHERE i.id = ?`).get(id);
}

router.get('/car/:carId', (req, res) => {
  res.json(db.prepare(`${ITEM_SELECT} WHERE i.car_id = ? ORDER BY i.sort_order, i.id`).all(Number(req.params.carId)));
});

router.post('/car/:carId/items', (req, res) => {
  const carId = Number(req.params.carId);
  const label = String(req.body.label || '').trim();
  if (!db.prepare('SELECT 1 FROM cars WHERE id = ?').get(carId)) return res.status(404).json({ error: 'Car not found' });
  if (!label) return res.status(400).json({ error: 'Step name is required' });
  const { next } = db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM checklist_items WHERE car_id = ?')
    .get(carId);
  const info = db.prepare('INSERT INTO checklist_items (car_id, label, sort_order) VALUES (?, ?, ?)').run(carId, label, next);
  // A new, unticked step means a "Ready for Sale" car is no longer ready.
  syncStatusWithChecklist(carId);
  res.status(201).json(getItem(info.lastInsertRowid));
});

/** Tick or untick. Records who did it and when. May change the car's status. */
router.post('/items/:id/toggle', (req, res) => {
  const item = getItem(Number(req.params.id));
  if (!item) return res.status(404).json({ error: 'Item not found' });
  const done = !!req.body.done;

  db.transaction(() => {
    if (done) {
      db.prepare(`UPDATE checklist_items SET done = 1, done_by = ?, done_at = datetime('now') WHERE id = ?`)
        .run(req.user.id, item.id);
    } else {
      db.prepare('UPDATE checklist_items SET done = 0, done_by = NULL, done_at = NULL WHERE id = ?').run(item.id);
    }
    syncStatusWithChecklist(item.car_id);
  })();

  const car = db.prepare('SELECT status FROM cars WHERE id = ?').get(item.car_id);
  res.json({ item: getItem(item.id), carStatus: car.status });
});

router.patch('/items/:id', (req, res) => {
  const item = getItem(Number(req.params.id));
  if (!item) return res.status(404).json({ error: 'Item not found' });
  const staffId = req.body.assigned_to ? Number(req.body.assigned_to) : null;
  if (staffId && !db.prepare('SELECT 1 FROM staff WHERE id = ? AND active = 1').get(staffId)) {
    return res.status(400).json({ error: 'Staff member not found' });
  }
  db.prepare('UPDATE checklist_items SET assigned_to = ? WHERE id = ?').run(staffId, item.id);
  res.json(getItem(item.id));
});

router.delete('/items/:id', requireRole('admin'), (req, res) => {
  const item = getItem(Number(req.params.id));
  if (!item) return res.status(404).json({ error: 'Item not found' });
  db.prepare('DELETE FROM checklist_items WHERE id = ?').run(item.id);
  syncStatusWithChecklist(item.car_id); // removing the last open step may complete it
  res.json({ ok: true });
});

module.exports = router;
