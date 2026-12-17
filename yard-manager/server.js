/**
 * server.js — Yard Manager entry point.
 *
 * Start with:  npm start
 * Then open:   http://localhost:3000   (or http://<this-PC's-IP>:3000 on a phone)
 *
 * Settings (all optional, as environment variables):
 *   PORT            default 3000
 *   SESSION_SECRET  default: random, saved to data/session-secret
 */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const multer = require('multer');

const { db, ROLES, CAR_TYPES, STATUSES } = require('./db/database');
const { seedIfEmpty } = require('./db/seed');
const { requireLogin } = require('./middleware/auth');

const PORT = Number(process.env.PORT) || 3000;

// Load sample data into a brand-new database.
seedIfEmpty();

// ---------------------------------------------------------------------------
// Session secret: keep the same one across restarts so people stay logged in.
// ---------------------------------------------------------------------------
function sessionSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const file = path.join(__dirname, 'data', 'session-secret');
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'));
  return fs.readFileSync(file, 'utf8').trim();
}

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(
  session({
    secret: sessionSecret(),
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', maxAge: 12 * 60 * 60 * 1000 }, // one shift
  })
);

// ---------------------------------------------------------------------------
// API routes
// ---------------------------------------------------------------------------
app.use('/api/auth', require('./routes/auth'));

// Everything below needs a logged-in user.
app.use('/api', requireLogin);

/** Lists the frontend needs for dropdowns. */
app.get('/api/meta', (req, res) => {
  res.json({
    roles: ROLES,
    carTypes: CAR_TYPES,
    statuses: STATUSES,
    locations: db.prepare('SELECT id, name FROM locations ORDER BY sort_order, name').all(),
  });
});

app.use('/api/staff', require('./routes/staff'));
app.use('/api/cars', require('./routes/cars'));
app.use('/api/checklists', require('./routes/checklists'));

// Unknown API route -> JSON 404 (instead of an HTML page).
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// ---------------------------------------------------------------------------
// Car photos (logged-in users only) and the static frontend
// ---------------------------------------------------------------------------
app.use('/uploads', requireLogin, express.static(path.join(__dirname, 'uploads')));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

// ---------------------------------------------------------------------------
// Error handler: turns thrown errors (e.g. a bad photo upload) into JSON.
// ---------------------------------------------------------------------------
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Photo is too large (max 10 MB)' : err.message;
    return res.status(400).json({ error: msg });
  }
  if (err && err.message === 'Photo must be an image') {
    return res.status(400).json({ error: err.message });
  }
  // Errors Express already classified as the client's fault (e.g. bad JSON).
  if (err && err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: 'Bad request' });
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
});

app.listen(PORT, () => {
  console.log(`Yard Manager running on http://localhost:${PORT}`);
});
