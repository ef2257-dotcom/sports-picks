/**
 * routes/auth.js — login, logout, "who am I".
 *
 * Login flow: the login page shows a list of staff names (so nobody has to
 * type their name on a phone), the user picks theirs and types a 4-digit PIN.
 *
 * Brute-force protection: 5 wrong PINs locks that staff member out for
 * 5 minutes (kept in memory; resets when the server restarts).
 */
const express = require('express');
const { db } = require('../db/database');
const { verifyPin, requireLogin } = require('../middleware/auth');

const router = express.Router();

const MAX_ATTEMPTS = 5;
const LOCK_MS = 5 * 60 * 1000;
const failures = new Map(); // staffId -> { count, lockedUntil }

/** Public: list of active staff names for the login dropdown. */
router.get('/staff-names', (req, res) => {
  const rows = db
    .prepare('SELECT id, name FROM staff WHERE active = 1 ORDER BY name')
    .all();
  res.json(rows);
});

/** POST { staffId, pin } -> logs in and returns the user. */
router.post('/login', (req, res) => {
  const staffId = Number(req.body.staffId);
  const pin = String(req.body.pin || '');

  const f = failures.get(staffId);
  if (f && f.lockedUntil > Date.now()) {
    const mins = Math.ceil((f.lockedUntil - Date.now()) / 60000);
    return res.status(429).json({ error: `Too many wrong PINs. Try again in ${mins} min.` });
  }

  const staff = db
    .prepare('SELECT id, name, role, pin_hash FROM staff WHERE id = ? AND active = 1')
    .get(staffId);

  if (!staff || !verifyPin(pin, staff.pin_hash)) {
    const count = (f ? f.count : 0) + 1;
    failures.set(staffId, {
      count: count >= MAX_ATTEMPTS ? 0 : count,
      lockedUntil: count >= MAX_ATTEMPTS ? Date.now() + LOCK_MS : 0,
    });
    return res.status(401).json({ error: 'Wrong name or PIN' });
  }

  failures.delete(staffId);
  // New session id on login (prevents session fixation).
  req.session.regenerate((err) => {
    if (err) return res.status(500).json({ error: 'Login failed' });
    req.session.staffId = staff.id;
    res.json({ id: staff.id, name: staff.name, role: staff.role });
  });
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

/** Returns the logged-in user, or 401 if not logged in. */
router.get('/me', requireLogin, (req, res) => {
  res.json(req.user);
});

module.exports = router;
