/**
 * routes/staff.js — staff management.
 *
 * GET is open to any logged-in user (needed later for "assign to" lists).
 * Adding, editing and removing staff is Admin only.
 *
 * "Remove" is a soft delete (active = 0): the person can no longer log in,
 * but their name stays on history such as "ticked by" and "moved by".
 */
const express = require('express');
const { db, ROLES } = require('../db/database');
const { hashPin, isValidPin, requireRole } = require('../middleware/auth');

const router = express.Router();

router.get('/', (req, res) => {
  const rows = db
    .prepare('SELECT id, name, role, active, created_at FROM staff WHERE active = 1 ORDER BY name')
    .all();
  res.json(rows);
});

/** Shared validation for add/edit. Returns an error message or null. */
function validate({ name, role, pin }, { pinRequired }) {
  if (!name || !String(name).trim()) return 'Name is required';
  if (!ROLES.includes(role)) return 'Role must be admin, sales or yard';
  if ((pinRequired || pin) && !isValidPin(pin)) return 'PIN must be exactly 4 digits';
  return null;
}

/** Names must be unique among active staff, since staff log in by name. */
function nameTaken(name, exceptId = 0) {
  return !!db
    .prepare('SELECT 1 FROM staff WHERE active = 1 AND lower(name) = lower(?) AND id != ?')
    .get(String(name).trim(), exceptId);
}

router.post('/', requireRole('admin'), (req, res) => {
  const err = validate(req.body, { pinRequired: true });
  if (err) return res.status(400).json({ error: err });
  if (nameTaken(req.body.name)) return res.status(400).json({ error: 'Someone already has that name' });

  const info = db
    .prepare('INSERT INTO staff (name, role, pin_hash) VALUES (?, ?, ?)')
    .run(req.body.name.trim(), req.body.role, hashPin(req.body.pin));
  res.status(201).json({ id: info.lastInsertRowid });
});

/** Edit name / role, and optionally reset the PIN (leave pin blank to keep it). */
router.patch('/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM staff WHERE id = ? AND active = 1').get(id);
  if (!existing) return res.status(404).json({ error: 'Staff member not found' });

  const err = validate(req.body, { pinRequired: false });
  if (err) return res.status(400).json({ error: err });
  if (nameTaken(req.body.name, id)) return res.status(400).json({ error: 'Someone already has that name' });

  // Don't let the admin lock themselves out of admin.
  if (id === req.user.id && req.body.role !== 'admin') {
    return res.status(400).json({ error: "You can't remove your own admin role" });
  }

  db.prepare('UPDATE staff SET name = ?, role = ?, pin_hash = ? WHERE id = ?').run(
    req.body.name.trim(),
    req.body.role,
    req.body.pin ? hashPin(req.body.pin) : existing.pin_hash,
    id
  );
  res.json({ ok: true });
});

router.delete('/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: "You can't remove yourself" });

  const info = db.prepare('UPDATE staff SET active = 0 WHERE id = ? AND active = 1').run(id);
  if (!info.changes) return res.status(404).json({ error: 'Staff member not found' });
  res.json({ ok: true });
});

module.exports = router;
