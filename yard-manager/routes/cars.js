/**
 * routes/cars.js — add, edit, search and filter cars; photo upload.
 *
 * Any logged-in staff member can add/edit cars and change status/location.
 * Only Admin can delete a car.
 */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const { db, CAR_TYPES, STATUSES } = require('../db/database');
const { requireRole } = require('../middleware/auth');
const { CAR_SELECT, getCar, setStatus, setLocation } = require('../lib/cars');
const { createChecklist } = require('../lib/checklists');

const router = express.Router();

// ---------------------------------------------------------------------------
// Photo uploads: saved into /uploads with a random file name, images only.
// ---------------------------------------------------------------------------
const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => {
      const ext = (path.extname(file.originalname) || '.jpg').toLowerCase();
      cb(null, `car-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB — phone photos are big
  fileFilter: (req, file, cb) => {
    if (/^image\//.test(file.mimetype)) cb(null, true);
    else cb(new Error('Photo must be an image'));
  },
});

/** Delete an old photo file (ignores errors if it's already gone). */
function removePhoto(photoPath) {
  if (!photoPath) return;
  fs.unlink(path.join(UPLOAD_DIR, path.basename(photoPath)), () => {});
}

// ---------------------------------------------------------------------------
// Validation: tidy up the form fields and check required ones.
// ---------------------------------------------------------------------------
function cleanCar(body) {
  const t = (v) => (v == null ? '' : String(v).trim());
  const car = {
    stock_no: t(body.stock_no).toUpperCase(),
    vin: t(body.vin).toUpperCase() || null,
    rego: t(body.rego).toUpperCase() || null,
    make: t(body.make),
    model: t(body.model),
    year: body.year ? Number(body.year) : null,
    colour: t(body.colour) || null,
    type: t(body.type),
  };
  let error = null;
  if (!car.stock_no) error = 'Stock number is required';
  else if (!car.make || !car.model) error = 'Make and model are required';
  else if (!CAR_TYPES.includes(car.type)) error = 'Type must be New, Used or Trade-in';
  else if (car.year && (car.year < 1950 || car.year > 2100)) error = 'Year looks wrong';
  else if (car.vin && car.vin.length !== 17) error = 'VIN must be 17 characters';
  return { car, error };
}

function stockTaken(stockNo, exceptId = 0) {
  return !!db.prepare('SELECT 1 FROM cars WHERE stock_no = ? AND id != ?').get(stockNo, exceptId);
}

// ---------------------------------------------------------------------------
// GET /api/cars?q=&status=&location=&type=
//   q        : free text — stock no, VIN, rego, make, model, colour
//   status   : exact status, or "active" = everything except Delivered
//   location : location id
//   type     : new / used / trade
// ---------------------------------------------------------------------------
router.get('/', (req, res) => {
  const where = [];
  const params = [];
  const { q, status, location, type } = req.query;

  if (q && q.trim()) {
    where.push(`(c.stock_no LIKE ? OR c.vin LIKE ? OR c.rego LIKE ? OR c.make LIKE ?
                 OR c.model LIKE ? OR c.colour LIKE ? OR (c.make || ' ' || c.model) LIKE ?)`);
    const like = `%${q.trim()}%`;
    params.push(like, like, like, like, like, like, like);
  }
  if (status === 'active') where.push(`c.status != 'Delivered'`);
  else if (status && STATUSES.includes(status)) {
    where.push('c.status = ?');
    params.push(status);
  }
  if (location) {
    where.push('c.location_id = ?');
    params.push(Number(location));
  }
  if (type && CAR_TYPES.includes(type)) {
    where.push('c.type = ?');
    params.push(type);
  }

  const sql = `${CAR_SELECT}
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY c.created_at DESC, c.id DESC`;
  res.json(db.prepare(sql).all(...params));
});

router.get('/:id', (req, res) => {
  const car = getCar(Number(req.params.id));
  if (!car) return res.status(404).json({ error: 'Car not found' });
  res.json(car);
});

// ---------------------------------------------------------------------------
// POST /api/cars  (multipart form, optional "photo" file)
// ---------------------------------------------------------------------------
router.post('/', upload.single('photo'), (req, res) => {
  const { car, error } = cleanCar(req.body);
  const fail = (code, msg) => {
    if (req.file) removePhoto(req.file.filename);
    res.status(code).json({ error: msg });
  };
  if (error) return fail(400, error);
  if (stockTaken(car.stock_no)) return fail(400, `Stock number ${car.stock_no} already exists`);

  // A transaction means either everything is saved, or nothing is.
  const create = db.transaction(() => {
    const info = db.prepare(`
      INSERT INTO cars (stock_no, vin, rego, make, model, year, colour, type, photo_path)
      VALUES (@stock_no, @vin, @rego, @make, @model, @year, @colour, @type, @photo_path)
    `).run({ ...car, photo_path: req.file ? `/uploads/${req.file.filename}` : null });
    const id = info.lastInsertRowid;

    // Auto-create the prep checklist from the template for this car type.
    createChecklist(id, car.type);

    // First location goes through setLocation so it shows in the movement log.
    if (req.body.location_id) setLocation(id, req.body.location_id, req.user.id, 'Arrived');
    return id;
  });

  const id = create();
  res.status(201).json(getCar(id));
});

// ---------------------------------------------------------------------------
// PATCH /api/cars/:id  (multipart form) — edit details, optional new photo.
// Send remove_photo=1 to delete the current photo.
// ---------------------------------------------------------------------------
router.patch('/:id', upload.single('photo'), (req, res) => {
  const id = Number(req.params.id);
  const existing = getCar(id);
  const fail = (code, msg) => {
    if (req.file) removePhoto(req.file.filename);
    res.status(code).json({ error: msg });
  };
  if (!existing) return fail(404, 'Car not found');

  const { car, error } = cleanCar(req.body);
  if (error) return fail(400, error);
  if (stockTaken(car.stock_no, id)) return fail(400, `Stock number ${car.stock_no} already exists`);

  let photo = existing.photo_path;
  if (req.file || req.body.remove_photo === '1') {
    removePhoto(existing.photo_path);
    photo = req.file ? `/uploads/${req.file.filename}` : null;
  }

  db.prepare(`
    UPDATE cars SET stock_no=@stock_no, vin=@vin, rego=@rego, make=@make, model=@model,
      year=@year, colour=@colour, type=@type, photo_path=@photo_path
    WHERE id=@id
  `).run({ ...car, photo_path: photo, id });
  res.json(getCar(id));
});

/** POST /api/cars/:id/status { status } */
router.post('/:id/status', (req, res) => {
  const id = Number(req.params.id);
  if (!getCar(id)) return res.status(404).json({ error: 'Car not found' });
  if (!STATUSES.includes(req.body.status)) return res.status(400).json({ error: 'Invalid status' });
  setStatus(id, req.body.status);
  res.json(getCar(id));
});

/** POST /api/cars/:id/location { location_id, reason } — logged as a movement. */
router.post('/:id/location', (req, res) => {
  const id = Number(req.params.id);
  if (!getCar(id)) return res.status(404).json({ error: 'Car not found' });
  const loc = Number(req.body.location_id);
  if (!db.prepare('SELECT 1 FROM locations WHERE id = ?').get(loc)) {
    return res.status(400).json({ error: 'Pick a location' });
  }
  setLocation(id, loc, req.user.id, String(req.body.reason || '').trim());
  res.json(getCar(id));
});

router.delete('/:id', requireRole('admin'), (req, res) => {
  const car = getCar(Number(req.params.id));
  if (!car) return res.status(404).json({ error: 'Car not found' });
  db.prepare('DELETE FROM cars WHERE id = ?').run(car.id);
  removePhoto(car.photo_path);
  res.json({ ok: true });
});

module.exports = router;
