'use strict';
/**
 * Postgres data layer (Supabase).
 *
 * The original app used better-sqlite3's synchronous prepare().get/all/run API. To keep the route and
 * safety logic readable, this module exposes the same shape, but every call returns a Promise:
 *
 *   await db.prepare('SELECT * FROM zones WHERE id = ?').get(id)
 *   await db.prepare('INSERT INTO zones (name) VALUES (?)').run(name)  // -> { lastInsertRowid, changes }
 *
 * `?` placeholders are rewritten to $1, $2 … and INSERTs get `RETURNING id` automatically.
 * The schema itself lives in supabase/migrations/.
 */
const { Pool, types } = require('pg');

// int8 (COUNT(*)) and numeric come back as strings by default; the API expects numbers.
types.setTypeParser(20, (v) => Number(v));
types.setTypeParser(1700, (v) => Number(v));
// timestamptz -> ISO-8601 string, exactly what the SQLite version stored and the UI parses.
types.setTypeParser(1184, (v) => {
  let s = String(v).replace(' ', 'T');
  if (/[+-]\d\d$/.test(s)) s += ':00';           // "+00" -> "+00:00"
  return new Date(s).toISOString();
});

let pool = null;
function getPool() {
  if (pool) return pool;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set. Use the Supabase "Transaction pooler" connection string.');
  }
  pool = new Pool({
    connectionString,
    // Serverless: one connection per function instance; the Supabase pooler multiplexes them.
    max: process.env.VERCEL ? 1 : 10,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 8000,
    ssl: process.env.DATABASE_SSL === 'disable' ? false : { rejectUnauthorized: false }
  });
  pool.on('error', (err) => console.error('[db] idle client error:', err.message));
  return pool;
}

// Tables keyed by something other than an integer `id` (no RETURNING id on their INSERTs).
const NO_ID_TABLES = new Set(['sessions', 'settings']);

function toPg(sql) {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

async function query(sql, params = []) {
  return getPool().query(toPg(sql), params);
}

function prepare(sql) {
  return {
    async get(...params) {
      const r = await query(sql, params);
      return r.rows[0];
    },
    async all(...params) {
      const r = await query(sql, params);
      return r.rows;
    },
    async run(...params) {
      let text = sql;
      const m = /^\s*insert\s+into\s+(?:public\.)?"?(\w+)"?/i.exec(text);
      const isInsert = !!m;
      if (isInsert && !NO_ID_TABLES.has(m[1].toLowerCase()) && !/\breturning\b/i.test(text) && !/\bon\s+conflict\b/i.test(text)) {
        text += ' RETURNING id';
      }
      const r = await query(text, params);
      return {
        lastInsertRowid: isInsert && r.rows[0] ? r.rows[0].id : undefined,
        changes: r.rowCount
      };
    }
  };
}

const db = { prepare, query, getPool };

const now = () => new Date().toISOString();

async function getSetting(key, fallback) {
  const row = await db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  if (!row) return fallback;
  try { return JSON.parse(row.value); } catch { return fallback; }
}

async function setSetting(key, value) {
  await db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?)
                    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`)
    .run(key, JSON.stringify(value));
  return value;
}

const DEFAULT_THRESHOLDS = {
  turbidity: { unit: 'NTU', green_max: 5, amber_max: 10, label: 'Turbidity', ideal: '< 5 NTU' },
  tds: { unit: 'ppm', green_max: 500, amber_max: 1000, label: 'TDS', ideal: '< 500 ppm' },
  ph: { unit: 'pH', green_min: 6.5, green_max: 8.5, amber_min: 6.0, amber_max: 9.0, label: 'pH', ideal: '6.5 – 8.5' }
};

const DEFAULT_SITE = {
  estate: 'Lurambi Estate',
  county: 'Kakamega County, Kenya',
  operator: 'Lurambi Water Committee',
  timezone: 'Africa/Nairobi',
  currency: 'KES',
  standard: 'WHO Guidelines for Drinking-water Quality (4th ed.)'
};

/** True for a Postgres unique-violation (replaces the old SQLite "UNIQUE" message check). */
const isUniqueViolation = (e) => !!e && e.code === '23505';

module.exports = { db, now, getSetting, setSetting, DEFAULT_THRESHOLDS, DEFAULT_SITE, isUniqueViolation };
