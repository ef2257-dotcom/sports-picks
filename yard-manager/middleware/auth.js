/**
 * middleware/auth.js
 * ----------------------------------------------------------------------------
 * - hashPin / verifyPin : store PINs safely (scrypt hash + random salt)
 * - requireLogin        : blocks API calls unless someone is logged in
 * - requireRole(...)    : blocks API calls unless the user has one of the roles
 * ----------------------------------------------------------------------------
 */
const crypto = require('crypto');
const { db } = require('../db/database');

/** Turn a 4-digit PIN into "salt:hash" for storage. */
function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

/** Check a typed PIN against the stored "salt:hash". */
function verifyPin(pin, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(String(pin), salt, 32);
  // timingSafeEqual avoids leaking information through response timing.
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}

/** A valid PIN is exactly 4 digits. */
function isValidPin(pin) {
  return /^\d{4}$/.test(String(pin || ''));
}

/**
 * Must be logged in. Also re-checks the database on every request so that a
 * staff member removed by the admin is logged out straight away.
 */
function requireLogin(req, res, next) {
  const id = req.session && req.session.staffId;
  if (!id) return res.status(401).json({ error: 'Please log in' });

  const user = db
    .prepare('SELECT id, name, role FROM staff WHERE id = ? AND active = 1')
    .get(id);
  if (!user) {
    req.session.destroy(() => {});
    return res.status(401).json({ error: 'Please log in' });
  }
  req.user = user; // available to every route after this
  next();
}

/** Must have one of the given roles, e.g. requireRole('admin'). */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to do that' });
    }
    next();
  };
}

module.exports = { hashPin, verifyPin, isValidPin, requireLogin, requireRole };
