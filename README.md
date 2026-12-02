# Makerspace Management System

Node.js + Express + MySQL app for running a student makerspace: inventory, checkouts, reservations, overdue tracking, skill matchmaking and analytics. Business rules (stock limits, auto-deduct/restore, audit log, low-stock alerts) live in **MySQL triggers**, so they hold no matter who writes to the database.

## Setup

```bash
npm install
mysql -u root < schema.sql      # FRESH install: drops & recreates ONLY the `makerspace` schema
# ...or, if you already have the v1 database with data:
mysql -u root < migrate_v2.sql  # one-time upgrade, keeps your data
node seed_demo.js               # optional: rich demo data (history, overdue, alerts, reservations)
npm start                       # http://localhost:3000
```

Config via `.env` (all optional): `DB_HOST DB_USER DB_PASSWORD DB_NAME PORT ADMIN_PIN POLL_MS NUDGE_HOUR`.

**Sign in:** Admin PIN is `admin123` (change with `ADMIN_PIN`). Students sign in with their Student ID. Sessions are kept in memory, so restarting the server signs everyone out.

## Features

| Area | What it does |
|---|---|
| Live dashboard | Polls every 3 s (1/3/5/10 s selector, pause/resume). Edits made directly in MySQL show up on their own. |
| Smart checkout | Pick an item, a quantity counter appears capped at what is actually free (stock minus today's reservations). One checkout ID per order, whatever the quantity. |
| Triggers | `before_checkout_insert` (firewall), `after_checkout_insert_update_stock` (deduct), `after_checkout_return` (restore, capped at total, plus audit), `after_checkout_log_insert` (audit), `after_vault_low_stock` (alerts). |
| Overdue & Inspection | Students submit **Apply for Return** with a condition note; Admin inspects physically to **Approve Return** (restores stock + Karma) or **Flag Defect** (quarantines stock, alerts admin, -15 Karma). Late items track urgency via `v_overdue_leaderboard` (`fn_days_overdue`). |
| Reservations | Reserve items for a future window. Stock is locked for that window: checkouts that would eat into it are refused. Admin clicks **Pick up** to turn a reservation into a checkout. |
| Matchmaker & AI Autofill | Exact matches, **Smart Matches** (synonym-aware ranked candidates via `lib/matchmaker.js`), in-box AI skill inference from project titles (`lib/ai.js`), and real-time **BOM Feasibility** (`v_project_bom_feasibility`). |
| Consumables | Items are `hardware` or `consumable`; consumables have a reorder point. Dropping to or below it raises an alert; admin restocks from the Admin tab. |
| Analytics (admin) | Totals, most-borrowed chart, 14-day trend, utilization heat table, "BUY MORE / IDLE" budget recommendations. |
| Nudges (admin) | Daily 08:00 job (and a button) writes overdue reminders to the `Notifications` table. Delivery is simulated (console) until you plug a provider into `deliver()` in `lib/notifications.js`. |
| Scanner | Header input accepts `STU-<id>` / `ITM-<id>` from any USB RFID/barcode reader (they type + Enter). Press `/` to focus. Camera scanning appears automatically in browsers with `BarcodeDetector` (Chrome). |
| Export / Import | Download hardware, students, projects, checkouts, log and reservations as CSV. Import hardware from CSV with per-row validation. |
| Roles | Admin: everything. Student: own checkouts/returns/reservations/projects only. |
| Accessibility | Skip link, ARIA tabs with arrow-key navigation, labelled forms, live regions, focus-visible rings, dark mode, high-contrast mode, reduced-motion support. |
| API docs | `http://localhost:3000/api-docs.html` (OpenAPI in `public/swagger.yaml`). |

## 5-minute demo script

1. **Sign in as Admin** (`admin123`). Show the Hardware Vault and the live-refresh controls.
2. **Checkout:** student `1`, pick an item, set quantity 5 (note the cap), submit. One checkout ID. Stock drops by 5 within 3 s.
3. **Firewall:** try to take more than the cap; refused. Then in MySQL: `INSERT INTO Checkouts (Student_ID, Item_ID, Quantity, Due_Date) VALUES (1, 1, 9999, CURDATE());` and show the trigger's hard error.
4. **Live DB:** `UPDATE Hardware_Vault SET Current_Available = Current_Available - 1 WHERE Item_ID = 2;` and watch the dashboard change with no refresh.
5. **Overdue:** point out the red (> 7 days) entries, click **Return** on one (stock restores), **Mark resolved** on another.
6. **Reservations tab:** reserve 3 units of an item for tomorrow, then try to check out more than what is left; blocked with an explanation. Click **Pick up** on the reservation that starts today.
7. **Matchmaker tab:** post a project needing `self-driving`; Smart Matches ranks ROS2 students first.
8. **Analytics tab:** charts and BUY MORE / IDLE recommendations. Toggle dark mode.
9. **Admin tab:** low-stock alert, restock it, **Send nudges now**, scroll the audit log, export CSVs.
10. **Scan:** type `ITM-3` or `STU-2` into the header box and watch the form fill in.

## Tests & CI

```bash
npm test                  # unit tests (no DB needed)
npm run test:integration  # also runs API tests; needs schema loaded (creates a few rows)
```

GitHub Actions (`.github/workflows/ci.yml`) loads the schema into a MySQL service, runs all tests and builds the Docker image. Run everything in containers with `docker compose up --build`.

## Project layout

```
server.js            Express routes
lib/                 auth, csv, matchmaker, notifications
public/              index.html, app.js, style.css, swagger.yaml, api-docs.html
schema.sql           fresh install (destructive for `makerspace` only)
migrate_v2.sql       upgrade from v1 (keeps data)
seed.js, seed_demo.js, exportData.js
tests/
```
