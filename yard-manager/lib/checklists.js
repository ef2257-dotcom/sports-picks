/**
 * lib/checklists.js
 * ----------------------------------------------------------------------------
 * Prep-checklist rules, kept in one place:
 *
 *   createChecklist(carId, type)
 *     Copies the template steps for that car type onto the car.
 *
 *   syncStatusWithChecklist(carId)
 *     Runs after every tick/untick:
 *       - first item ticked on an "Arrived" car  -> "In Prep"
 *       - every item ticked                      -> "Ready for Sale"
 *       - an item unticked on a "Ready for Sale" car -> back to "In Prep"
 *     Sold / Delivered cars are never changed automatically.
 * ----------------------------------------------------------------------------
 */
const { db } = require('../db/database');
const { setStatus } = require('./cars');

function createChecklist(carId, carType) {
  const steps = db
    .prepare('SELECT label, sort_order FROM checklist_templates WHERE car_type = ? ORDER BY sort_order, id')
    .all(carType);
  const ins = db.prepare('INSERT INTO checklist_items (car_id, label, sort_order) VALUES (?, ?, ?)');
  steps.forEach((s, i) => ins.run(carId, s.label, i));
  return steps.length;
}

function syncStatusWithChecklist(carId) {
  const car = db.prepare('SELECT status FROM cars WHERE id = ?').get(carId);
  if (!car) return;
  const { total, done } = db
    .prepare('SELECT COUNT(*) AS total, COALESCE(SUM(done), 0) AS done FROM checklist_items WHERE car_id = ?')
    .get(carId);
  if (total === 0) return;

  if (done === total && ['Arrived', 'In Prep'].includes(car.status)) {
    setStatus(carId, 'Ready for Sale');
  } else if (done < total && car.status === 'Ready for Sale') {
    setStatus(carId, 'In Prep');
  } else if (done > 0 && done < total && car.status === 'Arrived') {
    setStatus(carId, 'In Prep');
  }
}

module.exports = { createChecklist, syncStatusWithChecklist };
