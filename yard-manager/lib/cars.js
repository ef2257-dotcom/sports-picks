/**
 * lib/cars.js
 * ----------------------------------------------------------------------------
 * Shared "business rules" for cars, used by several routes so the rules live
 * in one place:
 *   - setStatus()   changes status and stamps status_changed_at
 *   - setLocation() changes location AND always writes a movement-log row
 *   - getCar()      loads one car with its location name
 * ----------------------------------------------------------------------------
 */
const { db, STATUSES } = require('../db/database');

/** Base SELECT for cars: location name + checklist progress. */
const CAR_SELECT = `
  SELECT c.*, l.name AS location_name,
    (SELECT COUNT(*) FROM checklist_items i WHERE i.car_id = c.id)                AS items_total,
    (SELECT COUNT(*) FROM checklist_items i WHERE i.car_id = c.id AND i.done = 1) AS items_done
  FROM cars c
  LEFT JOIN locations l ON l.id = c.location_id
`;

function getCar(id) {
  return db.prepare(`${CAR_SELECT} WHERE c.id = ?`).get(id);
}

/** Change a car's status. Does nothing if it's already that status. */
function setStatus(carId, status) {
  if (!STATUSES.includes(status)) throw new Error('Invalid status');
  db.prepare(`
    UPDATE cars SET status = ?, status_changed_at = datetime('now')
    WHERE id = ? AND status != ?
  `).run(status, carId, status);
}

/**
 * Move a car to a new location and record it in the movement log.
 * Does nothing if the car is already there.
 */
function setLocation(carId, toLocationId, staffId, reason) {
  const car = db.prepare('SELECT location_id FROM cars WHERE id = ?').get(carId);
  if (!car) throw new Error('Car not found');
  const to = toLocationId ? Number(toLocationId) : null;
  if (car.location_id === to) return false;

  db.prepare('UPDATE cars SET location_id = ? WHERE id = ?').run(to, carId);
  db.prepare(`
    INSERT INTO movements (car_id, from_location_id, to_location_id, moved_by, reason)
    VALUES (?, ?, ?, ?, ?)
  `).run(carId, car.location_id, to, staffId, reason || null);
  return true;
}

module.exports = { CAR_SELECT, getCar, setStatus, setLocation };
