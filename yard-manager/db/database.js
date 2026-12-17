/**
 * db/database.js
 * ----------------------------------------------------------------------------
 * Opens the SQLite database (data/yard.db) and creates all tables if they
 * don't exist yet. Every other file imports `db` from here.
 *
 * The full schema for every phase is created up front so the database never
 * needs a migration as new features are switched on.
 * ----------------------------------------------------------------------------
 */
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const DATA_DIR = path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'yard.db');
const db = new Database(DB_PATH);

// WAL mode = better concurrency for several phones hitting the server at once.
db.pragma('journal_mode = WAL');
// SQLite doesn't enforce foreign keys unless you ask it to.
db.pragma('foreign_keys = ON');

// ---------------------------------------------------------------------------
// Fixed lists used across the app (also sent to the frontend via /api/meta)
// ---------------------------------------------------------------------------
const ROLES = ['admin', 'sales', 'yard'];
const CAR_TYPES = ['new', 'used', 'trade'];
const STATUSES = ['Arrived', 'In Prep', 'Ready for Sale', 'Sold', 'Delivered'];

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------
db.exec(`
  -- Staff who can log in. PIN is stored hashed (never in plain text).
  CREATE TABLE IF NOT EXISTS staff (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT    NOT NULL,
    pin_hash   TEXT    NOT NULL,
    role       TEXT    NOT NULL CHECK (role IN ('admin','sales','yard')),
    active     INTEGER NOT NULL DEFAULT 1,      -- 0 = removed (kept for history)
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  -- Places a car can be in the yard.
  CREATE TABLE IF NOT EXISTS locations (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT    NOT NULL UNIQUE,
    sort_order INTEGER NOT NULL DEFAULT 0
  );

  -- One row per car in stock.
  CREATE TABLE IF NOT EXISTS cars (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    stock_no          TEXT    NOT NULL UNIQUE,
    vin               TEXT,
    rego              TEXT,
    make              TEXT    NOT NULL,
    model             TEXT    NOT NULL,
    year              INTEGER,
    colour            TEXT,
    type              TEXT    NOT NULL CHECK (type IN ('new','used','trade')),
    status            TEXT    NOT NULL DEFAULT 'Arrived'
                      CHECK (status IN ('Arrived','In Prep','Ready for Sale','Sold','Delivered')),
    location_id       INTEGER REFERENCES locations(id),
    photo_path        TEXT,
    created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
    status_changed_at TEXT    NOT NULL DEFAULT (datetime('now'))  -- used for "stuck in prep"
  );

  -- Phase 2: master list of checklist steps per car type (admin-editable).
  CREATE TABLE IF NOT EXISTS checklist_templates (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    car_type   TEXT    NOT NULL CHECK (car_type IN ('new','used','trade')),
    label      TEXT    NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
  );

  -- Phase 2: a copy of the template steps for each individual car.
  CREATE TABLE IF NOT EXISTS checklist_items (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    car_id      INTEGER NOT NULL REFERENCES cars(id) ON DELETE CASCADE,
    label       TEXT    NOT NULL,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    assigned_to INTEGER REFERENCES staff(id),
    done        INTEGER NOT NULL DEFAULT 0,
    done_by     INTEGER REFERENCES staff(id),
    done_at     TEXT
  );

  -- Phase 3: every time keys are taken or returned.
  CREATE TABLE IF NOT EXISTS key_events (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    car_id   INTEGER NOT NULL REFERENCES cars(id) ON DELETE CASCADE,
    staff_id INTEGER NOT NULL REFERENCES staff(id),
    action   TEXT    NOT NULL CHECK (action IN ('take','return')),
    at       TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  -- Phase 4: every location change.
  CREATE TABLE IF NOT EXISTS movements (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    car_id           INTEGER NOT NULL REFERENCES cars(id) ON DELETE CASCADE,
    from_location_id INTEGER REFERENCES locations(id),
    to_location_id   INTEGER REFERENCES locations(id),
    moved_by         INTEGER REFERENCES staff(id),
    reason           TEXT,
    at               TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_cars_status      ON cars(status);
  CREATE INDEX IF NOT EXISTS idx_items_car        ON checklist_items(car_id);
  CREATE INDEX IF NOT EXISTS idx_items_assigned   ON checklist_items(assigned_to);
  CREATE INDEX IF NOT EXISTS idx_key_events_car   ON key_events(car_id, id);
  CREATE INDEX IF NOT EXISTS idx_movements_car    ON movements(car_id, id);
`);

module.exports = { db, ROLES, CAR_TYPES, STATUSES, DB_PATH };
