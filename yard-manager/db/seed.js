/**
 * db/seed.js
 * ----------------------------------------------------------------------------
 * Sample data so you can test straight away.
 *
 *  - server.js calls seedIfEmpty() on start: it only adds data to an empty DB.
 *  - `npm run seed` WIPES everything and reloads the sample data.
 *
 * Sample logins (name / PIN):
 *   Alex Morgan  (Admin)  1234
 *   Priya Shah   (Sales)  1111
 *   Tom Nguyen   (Sales)  2222
 *   Jess Walker  (Yard)   3333
 *   Mike Rossi   (Yard)   4444
 *   Lena Fischer (Yard)   5555
 * ----------------------------------------------------------------------------
 */
const { db } = require('./database');
const { hashPin } = require('../middleware/auth');

const STAFF = [
  ['Alex Morgan', 'admin', '1234'],
  ['Priya Shah', 'sales', '1111'],
  ['Tom Nguyen', 'sales', '2222'],
  ['Jess Walker', 'yard', '3333'],
  ['Mike Rossi', 'yard', '4444'],
  ['Lena Fischer', 'yard', '5555'],
];

const LOCATIONS = [
  'Front Lot', 'Back Lot', 'Workshop', 'Detail Bay', 'Panel Shop', 'Out on Test Drive',
];

// [stock, vin, rego, make, model, year, colour, type, status, location, daysAgoAdded]
const CARS = [
  ['N1001', 'JTMBFREV10D012345', null,     'Toyota',     'RAV4 GX',       2026, 'Glacier White', 'new',   'Arrived',        'Back Lot',   0],
  ['N1002', 'JTMBFREV10D012346', null,     'Toyota',     'RAV4 Cruiser',  2026, 'Eclipse Black', 'new',   'In Prep',        'Detail Bay', 1],
  ['N1003', 'MR0EX3CD100123456', null,     'Toyota',     'HiLux SR5',     2026, 'Silver Sky',    'new',   'In Prep',        'Workshop',   5],
  ['N1004', 'JTDKBRFU80J012347', null,     'Toyota',     'Corolla Ascent',2026, 'Feverish Red',  'new',   'Ready for Sale', 'Front Lot',  8],
  ['N1005', 'JTNKHMBX40J012348', null,     'Toyota',     'Camry Ascent',  2026, 'Graphite',      'new',   'Sold',           'Front Lot', 12],
  ['U2001', 'KMHJ381ABMU123456', 'ABC12D', 'Hyundai',    'Tucson Elite',  2021, 'Phantom Black', 'used',  'In Prep',        'Panel Shop', 4],
  ['U2002', 'WVWZZZAUZLW123456', 'XYZ98K', 'Volkswagen', 'Golf 110TSI',   2020, 'Pure White',    'used',  'Ready for Sale', 'Front Lot', 10],
  ['U2003', '6FPAAAJGSWKA12345', 'FRD4X4', 'Ford',       'Ranger XLT',    2019, 'Blue Lightning','used',  'Arrived',        'Back Lot',   0],
  ['T3001', 'JM0KF4W7A00123456', 'MZD333', 'Mazda',      'CX-5 Maxx',     2018, 'Soul Red',      'trade', 'In Prep',        'Workshop',   2],
  ['T3002', 'MALC381CMKM123456', 'KIA555', 'Kia',        'Cerato S',      2019, 'Snow White',    'trade', 'Arrived',        'Back Lot',   1],
  ['T3003', 'JN1TBNT32Z0012345', 'NSN777', 'Nissan',     'X-Trail ST',    2017, 'Gun Metallic',  'trade', 'Ready for Sale', 'Front Lot',  9],
  ['U2004', 'MMBJNKL30KD012345', 'MIT808', 'Mitsubishi', 'Triton GLX',    2020, 'Titanium',      'used',  'Delivered',    null,         20],
];

// Default prep steps per car type (Admin can edit these in the app).
const TEMPLATES = {
  new: ['Remove plastics', 'Wash', 'Detail interior', 'Fuel check', 'Photos', 'Accessories fitted'],
  used: ['Mechanical inspection', 'Roadworthy', 'Wash', 'Full detail', 'Paint touch-up', 'Photos'],
  trade: ['Mechanical inspection', 'Roadworthy', 'Wash', 'Full detail', 'Paint touch-up', 'Photos'],
};

// For cars that are "In Prep": how many steps are already done, and who the
// remaining steps are assigned to (by staff name), so "My Tasks" has data.
const PREP_PROGRESS = {
  N1002: { done: 2, assign: ['Jess Walker', 'Mike Rossi'] },
  N1003: { done: 3, assign: ['Mike Rossi'] },
  U2001: { done: 4, assign: ['Lena Fischer', 'Jess Walker'] },
  T3001: { done: 1, assign: ['Jess Walker', 'Lena Fischer'] },
};

function seed() {
  const run = db.transaction(() => {
    // --- staff --------------------------------------------------------------
    const insStaff = db.prepare('INSERT INTO staff (name, role, pin_hash) VALUES (?, ?, ?)');
    for (const [name, role, pin] of STAFF) insStaff.run(name, role, hashPin(pin));
    const adminId = db.prepare("SELECT id FROM staff WHERE role = 'admin' LIMIT 1").get().id;

    // --- locations ----------------------------------------------------------
    const insLoc = db.prepare('INSERT INTO locations (name, sort_order) VALUES (?, ?)');
    LOCATIONS.forEach((name, i) => insLoc.run(name, i));
    const locId = (name) =>
      name ? db.prepare('SELECT id FROM locations WHERE name = ?').get(name).id : null;

    // --- checklist templates -----------------------------------------------
    const insTpl = db.prepare('INSERT INTO checklist_templates (car_type, label, sort_order) VALUES (?, ?, ?)');
    for (const [type, labels] of Object.entries(TEMPLATES)) labels.forEach((l, i) => insTpl.run(type, l, i));

    const staffId = (name) => db.prepare('SELECT id FROM staff WHERE name = ?').get(name).id;
    const insItem = db.prepare(`
      INSERT INTO checklist_items (car_id, label, sort_order, assigned_to, done, done_by, done_at)
      VALUES (?, ?, ?, ?, ?, ?, CASE WHEN ? THEN datetime('now', ?) END)
    `);

    // --- cars (+ a movement row so each car's history starts somewhere) -----
    const insCar = db.prepare(`
      INSERT INTO cars (stock_no, vin, rego, make, model, year, colour, type, status,
                        location_id, created_at, status_changed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
              datetime('now', ?), datetime('now', ?))
    `);
    const insMove = db.prepare(`
      INSERT INTO movements (car_id, from_location_id, to_location_id, moved_by, reason, at)
      VALUES (?, NULL, ?, ?, 'Arrived', datetime('now', ?))
    `);
    for (const c of CARS) {
      const [stock, vin, rego, make, model, year, colour, type, status, loc, days] = c;
      const ago = `-${days} days`;
      // Status changed "days" ago too, so the In Prep cars have realistic ages
      // (N1003 and U2001 are deliberately > 3 days, to test "stuck in prep").
      const info = insCar.run(stock, vin, rego, make, model, year, colour, type, status,
        locId(loc), ago, ago);
      const carId = info.lastInsertRowid;
      if (loc) insMove.run(carId, locId(loc), adminId, ago);

      // Checklist: none done if Arrived, partly done if In Prep, all done otherwise.
      const prog = PREP_PROGRESS[stock];
      const doneCount = status === 'Arrived' ? 0 : prog ? prog.done : TEMPLATES[type].length;
      TEMPLATES[type].forEach((label, i) => {
        const done = i < doneCount;
        // Spread the open steps of In Prep cars across the assigned staff.
        const assignee = !done && prog ? staffId(prog.assign[(i - doneCount) % prog.assign.length]) : null;
        const doneBy = done ? staffId(['Jess Walker', 'Mike Rossi', 'Lena Fischer'][i % 3]) : null;
        insItem.run(carId, label, i, assignee, done ? 1 : 0, doneBy, done ? 1 : 0, `-${Math.max(days - 1, 0)} days`);
      });
    }
  });
  run();
}

/** Called on server start: only seed a brand-new, empty database. */
function seedIfEmpty() {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM staff').get();
  if (n === 0) {
    seed();
    console.log('Empty database: loaded sample staff and cars.');
  }
}

/** Wipe all data (used by `npm run seed`). */
function resetAll() {
  db.exec(`
    DELETE FROM movements; DELETE FROM key_events; DELETE FROM checklist_items;
    DELETE FROM checklist_templates; DELETE FROM cars; DELETE FROM locations; DELETE FROM staff;
    DELETE FROM sqlite_sequence;
  `);
}

// Run directly: `node db/seed.js --reset`
if (require.main === module) {
  if (process.argv.includes('--reset')) {
    resetAll();
    console.log('All data wiped.');
  }
  seedIfEmpty();
  console.log('Done. Log in as Alex Morgan / 1234 (Admin).');
}

module.exports = { seedIfEmpty };
