# Yard Manager

An internal web app for a car dealership's yard and detailing staff. It is built for phones and runs on one PC in the office.

**Stack:** Node.js + Express, SQLite (better-sqlite3), plain HTML/JS + Tailwind (CDN).

## Run it

```bash
cd yard-manager
npm install
npm start
```

Open http://localhost:3000.

On first start the app creates `data/yard.db` and loads sample staff and cars.

### Use it from phones
1. The phones need to be on the same Wi‑Fi as the PC running the app.
2. Find the PC's IP address (Windows: `ipconfig`, Mac: System Settings → Network).
3. On each phone, open `http://<that-IP>:3000`.

### Sample logins
| Name | Role | PIN |
|---|---|---|
| Alex Morgan | Admin | 1234 |
| Priya Shah | Sales | 1111 |
| Tom Nguyen | Sales | 2222 |
| Jess Walker | Yard | 3333 |
| Mike Rossi | Yard | 4444 |
| Lena Fischer | Yard | 5555 |

### Reset to the sample data
```bash
npm run seed      # WIPES the database and reloads sample data
```

## Who can do what
| | Admin | Sales | Yard |
|---|---|---|---|
| View / search cars | ✅ | ✅ | ✅ |
| Add / edit cars, change status, move cars | ✅ | ✅ | ✅ |
| Delete cars | ✅ | | |
| Add / edit / remove staff | ✅ | | |

Five wrong PINs lock that name out for 5 minutes.

## Folder structure
```
server.js            entry point (Express, sessions, routes)
db/database.js       opens SQLite, creates tables
db/seed.js           sample data
middleware/auth.js   PIN hashing, login + role checks
lib/cars.js          shared car rules (status change, move + movement log)
routes/*.js          JSON API, one file per feature
public/*.html        pages; public/js/common.js has shared helpers
uploads/             car photos
data/yard.db         the database (back this file up!)
```

## Settings (optional environment variables)
- `PORT`: default `3000`
- `SESSION_SECRET`: if not set, a random one is created in `data/session-secret`

## Build phases
- [x] 1. Login + cars
- [ ] 2. Prep checklists
- [ ] 3. Key tracker
- [ ] 4. Movement log
- [ ] 5. Dashboard + TV mode
