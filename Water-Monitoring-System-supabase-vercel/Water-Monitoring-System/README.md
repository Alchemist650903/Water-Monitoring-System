# AquaSentinel — Lurambi Estate Water Safety Monitoring

A full-stack water-safety monitoring system for **Lurambi Estate (Kakamega County, Kenya)**.
ESP32 sensor nodes in PVC sample chambers measure **turbidity, TDS and pH**, grade each
sample against **WHO drinking-water limits**, drive a **red / amber / green traffic light**
at the chamber, and **close a motorised PVC valve** when the water is unsafe. Every sample
lands in a **Supabase (Postgres)** database and is presented through an operator dashboard
with sidebar navigation, CRUD for every core resource, and a resident view. The app runs on
**Vercel** (static UI + one Express serverless function).

---

## Screenshots

| | |
|---|---|
| ![Sign in](docs/screenshots/01-signin.png) | ![Estate overview](docs/screenshots/02-overview.png) |
| Sign-in with role-based accounts | Estate overview — traffic-light roll-up, KPIs, 24 h banded trend |
| ![Live readings](docs/screenshots/03-live-readings.png) | ![Sensor nodes](docs/screenshots/04-sensor-nodes.png) |
| Live readings — parameter trace + sample stream | Sensor nodes — provision, inspect, rotate API keys |
| ![Valves](docs/screenshots/05-valves.png) | ![Alerts](docs/screenshots/06-alerts.png) |
| Valves — open/close, auto vs manual, auto-shutoff | Alert queue — acknowledge, resolve with notes |
| ![Water orders](docs/screenshots/07-water-orders.png) | ![Thresholds](docs/screenshots/08-thresholds.png) |
| Water orders — resident requests and fulfilment | Thresholds — editable WHO grading bands |
| ![Build & wiring](docs/screenshots/09-build-wiring.png) | ![Mobile](docs/screenshots/10-mobile-resident.png) |
| Build & wiring — BOM, pin map, plumbing, firmware | Resident view on a 390 px phone |

---

## Deploy (Supabase + Vercel)

**1. Database.** Create a Supabase project, then apply `supabase/migrations/20261202000000_init_schema.sql`
(SQL editor, or `supabase db push`). It creates all tables and turns **row-level security on for every
table** with no public policies — the app talks to Postgres directly through the server, so nothing is
reachable through Supabase's public REST API.

**2. Connection string.** Supabase → *Connect* → **Transaction pooler** (port 6543). Copy it, fill in the
database password, and use it as `DATABASE_URL` (see `.env.example`).

**3. Vercel.** Import the GitHub repo (framework preset: *Other*; `vercel.json` already sets the build and
output directory). Add the environment variable `DATABASE_URL`, then deploy.

**4. First accounts.** Run the seed once from your machine (demo estate data + 30 h of history):

```bash
cp .env.example .env     # fill in DATABASE_URL
npm install
npm run seed             # prints a random password per demo account — shown once, store them
```

To start clean instead, skip the seed and create the first admin directly in SQL
(generate the hash with `node -e "const {hashPassword}=require('./server/auth');console.log(hashPassword('your-password'))"`).

### Run locally

```bash
npm install
DATABASE_URL=postgresql://... npm start      # http://localhost:4173
```

Use `DATABASE_SSL=disable` for a local Postgres without TLS.

### Accounts

`npm run seed` creates these accounts with **randomly generated passwords** (printed once at the end of
the run). Nothing in this repository is a working credential.

| Role | Email | Sees |
|------|-------|------|
| Administrator | `admin@lurambi.ke` | Everything incl. People + Thresholds |
| Operator | `operator@lurambi.ke` | Monitoring, valves, alerts, orders |
| Technician (operator) | `technician@lurambi.ke` | Same as operator |
| Resident | `resident@lurambi.ke` | Estate status, own zone, own orders |

Change the seeded passwords after first sign-in (**Profile**), or delete the demo users and create your own.

### Demo simulator

The seed switches the **demo simulator** on. Vercel functions cannot run a background timer, so the
simulator adds one sample per online node whenever the dashboard is polled (at most every 30 s) — the
estate looks alive while someone has it open. Turn it off under **Settings → Demo simulator** as soon as real
ESP32 nodes are reporting.

---

## What's inside

**Auth & roles** — email + password (scrypt hashed, per-user salt), httpOnly session
cookies, 7-day sessions, role-gated API routes *and* role-gated UI. Residents can only
read the estate and manage their own orders; operators run the network; admins also
manage people, thresholds and deletions. Every write is attributed in `audit_log`.

**Core resources (full CRUD)** — `zones`, `devices` (sensor nodes), `readings`
(create + filter, immutable by design), `valves`, `alerts`, `orders`, `users`.
Search, filters, sortable cards, optimistic UI on valve toggles, order status changes
and user suspension, with rollback + toast if the server rejects the change.

**Traffic-light engine** — one rule set shared by the API, the simulator and the ESP32
sketch:

| Condition | Lamp | Valve |
|-----------|------|-------|
| Turbidity ≤ 5 NTU · TDS ≤ 500 ppm · pH 6.5–8.5 | 🟢 Green | Open |
| Any parameter in the caution band | 🟡 Amber | Open (boil notice) |
| Any parameter past the unsafe limit | 🔴 Red | Auto-closes in `auto` mode |

Thresholds are editable in **Thresholds** (admin) and are validated so the green band
always sits inside the amber band. Alerts are auto-raised on breach, auto-resolved when
the parameter returns to green, and carry acknowledge → resolve lifecycle with notes.

**Dashboard UI** — sticky sidebar shell, KPI grid, 24 h trend chart with threshold bands,
zone roll-up traffic lights, alert queue, node cards, and dedicated pages for
Build & wiring and API docs. Loading skeletons, empty states, error states, toasts,
responsive down to 390 px with a slide-in drawer.

**Hardware** — `hardware/aqua_sentinel_node.ino` (ESP32 firmware: ADC reads, 2-point
calibration constants, local grading, LED lamp, L298N valve drive, HTTP ingest with
API-key auth) and `hardware/BUILD_GUIDE.md` (BOM, pin map, PVC chamber plumbing,
calibration, commissioning). Both are downloadable from the in-app **Build & wiring** page.

---

## API

All endpoints live under `/api`. Humans authenticate with the session cookie; devices
send `X-API-Key` (issued when a node is provisioned).

```bash
# ingest from an ESP32 node — the response tells the node which lamp to light
curl -X POST https://YOUR-APP.vercel.app/api/readings \
  -H "X-API-Key: <device key from the dashboard>" \
  -H "Content-Type: application/json" \
  -d '{"turbidity_ntu":14.2,"tds_ppm":430,"ph":7.1}'
```

```json
{
  "ok": true,
  "analysis": { "status": "red", "bands": { "turbidity": "red", "tds": "green", "ph": "green" } },
  "valves": [{ "id": 5, "state": "closed", "mode": "auto" }],
  "auto_shutoff": ["Central Kiosk Node — mains isolation valve"],
  "lamp": { "green": false, "amber": false, "red": true }
}
```

A device code on its own is not a credential: `POST /api/readings` requires the device's `X-API-Key`
(signed-in admins/operators may also log a manual sample from the dashboard).

`GET /api/dashboard` returns the full roll-up (counts, stats, device cards, zone
summaries, alerts, 24 h hourly trend) that the overview page renders. The in-app
**API & docs** page lists every route, its access level and the data model.

---

## Project layout

```
.
├── api/index.js                 Vercel function entry — wraps the Express app
├── server/
│   ├── app.js                   Express app (no listen) — API, headers, error handling
│   ├── index.js                 Local dev entry (`npm start`)
│   ├── db.js                    Postgres pool + async prepare().get/all/run helpers
│   ├── auth.js                  scrypt passwords, sessions, role guards, audit log
│   ├── safety.js                WHO grading, alert raising/auto-resolve, valve auto-shutoff
│   ├── api.js                   All REST routes
│   ├── simulator.js             Plausible telemetry, 30 h backfill, on-demand tick
│   └── seed.js                  Lurambi estate demo data (random demo passwords)
├── supabase/migrations/         Postgres schema + RLS lockdown
├── public/
│   ├── index.html               Single shell, loads the plain scripts in order
│   ├── css/styles.css           Design system, responsive layout
│   └── js/core.js               DOM helpers, API client, icons, shell, router, modals, toasts
│       js/charts.js             Dependency-free SVG line chart with threshold bands
│       js/pages/*.js            overview, readings, devices, zones, valves, alerts, orders,
│                                users, settings, hardware, docs, profile
├── hardware/
│   ├── aqua_sentinel_node.ino   ESP32 firmware (HTTPS ingest)
│   └── BUILD_GUIDE.md
├── scripts/copy-hardware.js     Build step: copies hardware/ into public/hardware/ for downloads
├── docs/screenshots/
└── vercel.json
```

No front-end build step, no external CDNs, no frameworks — the whole UI is hand-rolled so it
renders correctly inside sandboxed previews and offline field laptops alike.
