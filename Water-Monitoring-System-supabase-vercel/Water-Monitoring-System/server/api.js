'use strict';
const express = require('express');
const crypto = require('crypto');
const { db, now, getSetting, setSetting, DEFAULT_THRESHOLDS, DEFAULT_SITE, isUniqueViolation } = require('./db');
const {
  hashPassword, verifyPassword, createSession, destroySession, pruneSessions,
  userFromRequest, requireAuth, requireRole, audit, PUBLIC_USER_COLS
} = require('./auth');
const { classify, raiseAlerts, maybeAutoShutoff, autoResolve, thresholds, valvesForDevice } = require('./safety');
const { simulateTick, maybeSimulate } = require('./simulator');

const router = express.Router();
// HTTPS-only session cookie on Vercel / production; plain cookie for http://localhost dev.
const COOKIE_SECURE = !!process.env.VERCEL || process.env.NODE_ENV === 'production';
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const isAdmin = requireRole('admin');
const staff = requireRole('admin', 'operator');

/* ------------------------------------------------------------------ auth --- */

router.post('/auth/login', wrap(async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });
  const user = await db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(String(email).trim());
  if (!user || !user.active) return res.status(401).json({ error: 'No active account matches that email' });
  if (!verifyPassword(password, user.password_hash, user.salt)) return res.status(401).json({ error: 'Incorrect password' });
  await pruneSessions();
  const token = await createSession(user.id);
  await audit(user.id, 'login', 'user', user.id, 'Signed in');
  res.cookie('aqua_session', token, {
    httpOnly: true, sameSite: 'lax', secure: COOKIE_SECURE, maxAge: 7 * 864e5, path: '/'
  });
  const { password_hash, salt, ...safe } = user;
  res.json({ user: safe, token });
}));

router.post('/auth/logout', wrap(async (req, res) => {
  const user = await userFromRequest(req);
  if (user) {
    await destroySession(user.token);
    await audit(user.id, 'logout', 'user', user.id, 'Signed out');
  }
  res.clearCookie('aqua_session', { path: '/', httpOnly: true, sameSite: 'lax', secure: COOKIE_SECURE });
  res.json({ ok: true });
}));

router.get('/auth/me', requireAuth, wrap(async (req, res) => {
  const zone = req.user.zone_id ? await db.prepare('SELECT id, name, code FROM zones WHERE id = ?').get(req.user.zone_id) : null;
  res.json({ user: req.user, zone });
}));

router.patch('/auth/profile', requireAuth, wrap(async (req, res) => {
  const { name, phone, unit, password, current_password } = req.body || {};
  const me = await db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (password) {
    if (!current_password || !verifyPassword(current_password, me.password_hash, me.salt)) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }
    if (String(password).length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters' });
    const { hash, salt } = hashPassword(password);
    await db.prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?').run(hash, salt, me.id);
  }
  await db.prepare('UPDATE users SET name = COALESCE(?, name), phone = COALESCE(?, phone), unit = COALESCE(?, unit) WHERE id = ?')
    .run(name ?? null, phone ?? null, unit ?? null, me.id);
  await audit(me.id, 'update', 'user', me.id, 'Updated own profile');
  res.json({ user: await db.prepare(`SELECT ${PUBLIC_USER_COLS} FROM users WHERE id = ?`).get(me.id) });
}));

/* --------------------------------------------------------------- summary --- */

router.get('/dashboard', requireAuth, wrap(async (req, res) => {
  await maybeSimulate();
  const zones = await db.prepare('SELECT * FROM zones ORDER BY name').all();
  const devices = await db.prepare('SELECT * FROM devices ORDER BY name').all();

  const latestFor = db.prepare(`SELECT * FROM readings WHERE device_id = ? ORDER BY recorded_at DESC LIMIT 1`);
  const deviceCards = await Promise.all(devices.map(async (d) => {
    const latest = await latestFor.get(d.id);
    const zone = zones.find((z) => z.id === d.zone_id);
    return {
      ...scrubDevice(d, req.user.role),
      zone_name: zone ? zone.name : 'Unassigned',
      reading: latest || null,
      valves: await valvesForDevice(d.id)
    };
  }));

  // status roll-up
  const counts = { green: 0, amber: 0, red: 0, offline: 0 };
  deviceCards.forEach((d) => {
    if (d.status === 'offline') counts.offline += 1;
    else if (d.reading) counts[d.reading.status] += 1;
  });

  const zoneRollup = zones.map((z) => {
    const inZone = deviceCards.filter((d) => d.zone_id === z.id);
    let worst = 'green';
    inZone.forEach((d) => {
      if (d.status === 'offline') return;
      if (!d.reading) return;
      if (d.reading.status === 'red') worst = 'red';
      else if (d.reading.status === 'amber' && worst !== 'red') worst = 'amber';
    });
    const lastReading = inZone.map((d) => d.reading && d.reading.recorded_at).filter(Boolean).sort().pop() || null;
    return { ...z, status: inZone.length ? worst : 'unknown', device_count: inZone.length, last_reading: lastReading };
  });

  const openAlerts = await db.prepare(`SELECT a.*, d.name AS device_name, z.name AS zone_name
    FROM alerts a LEFT JOIN devices d ON d.id = a.device_id LEFT JOIN zones z ON z.id = a.zone_id
    WHERE a.status IN ('open','acknowledged') ORDER BY CASE a.severity WHEN 'critical' THEN 0 ELSE 1 END, a.created_at DESC`).all();

  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const series = await db.prepare(`SELECT recorded_at, device_id, turbidity_ntu, tds_ppm, ph, status
    FROM readings WHERE recorded_at >= ? ORDER BY recorded_at ASC`).all(since);

  const trend = buildTrend(series, devices);
  const stats = {
    households: zones.reduce((s, z) => s + (z.household_count || 0), 0),
    devices_total: devices.length,
    devices_online: devices.filter((d) => d.status === 'online').length,
    devices_maintenance: devices.filter((d) => d.status === 'maintenance').length,
    open_alerts: openAlerts.length,
    critical_alerts: openAlerts.filter((a) => a.severity === 'critical').length,
    readings_24h: series.length,
    valves_closed: (await db.prepare(`SELECT COUNT(*) c FROM valves WHERE state = 'closed'`).get()).c,
    valves_total: (await db.prepare(`SELECT COUNT(*) c FROM valves`).get()).c,
    avg_ph: avg(series.map((s) => s.ph)),
    avg_turbidity: avg(series.map((s) => s.turbidity_ntu)),
    avg_tds: avg(series.map((s) => s.tds_ppm)),
    open_orders: (await db.prepare(`SELECT COUNT(*) c FROM orders WHERE status IN ('pending','confirmed','dispatched')`).get()).c
  };

  const recentOrders = await db.prepare(`SELECT o.*, u.name AS user_name, z.name AS zone_name FROM orders o
    LEFT JOIN users u ON u.id = o.user_id LEFT JOIN zones z ON z.id = o.zone_id
    ORDER BY o.created_at DESC LIMIT 5`).all();

  res.json({
    counts, stats, devices: deviceCards, zones: zoneRollup, alerts: openAlerts.slice(0, 8),
    trend, recent_orders: recentOrders,
    thresholds: await thresholds(), site: await getSetting('site', DEFAULT_SITE)
  });
}));

function scrubDevice(d, role) {
  if (!d) return d;
  if (role === 'admin' || role === 'operator') return d;
  const { api_key, ...rest } = d;
  return rest;
}

function avg(nums) {
  const valid = nums.filter((n) => typeof n === 'number');
  if (!valid.length) return null;
  return Math.round((valid.reduce((a, b) => a + b, 0) / valid.length) * 100) / 100;
}

function buildTrend(rows, devices) {
  // bucket into hourly points for the last 24h; average across all devices
  const buckets = new Map();
  rows.forEach((r) => {
    const d = new Date(r.recorded_at);
    d.setMinutes(0, 0, 0);
    const key = d.toISOString();
    if (!buckets.has(key)) buckets.set(key, { t: key, turbidity: [], tds: [], ph: [], statuses: {} });
    const b = buckets.get(key);
    b.turbidity.push(r.turbidity_ntu);
    b.tds.push(r.tds_ppm);
    b.ph.push(r.ph);
    b.statuses[r.status] = (b.statuses[r.status] || 0) + 1;
  });
  return [...buckets.values()].sort((a, b) => a.t.localeCompare(b.t)).map((b) => {
    const worst = b.statuses.red ? 'red' : b.statuses.amber ? 'amber' : 'green';
    return {
      t: b.t,
      turbidity: avg(b.turbidity),
      tds: avg(b.tds),
      ph: avg(b.ph),
      status: worst
    };
  });
}

/* ----------------------------------------------------------------- zones --- */

router.get('/zones', requireAuth, wrap(async (req, res) => {
  const rows = await db.prepare(`SELECT z.*,
      (SELECT COUNT(*) FROM devices d WHERE d.zone_id = z.id) AS device_count,
      (SELECT COUNT(*) FROM alerts a WHERE a.zone_id = z.id AND a.status IN ('open','acknowledged')) AS open_alerts
    FROM zones z ORDER BY z.name`).all();
  res.json({ zones: rows });
}));

router.post('/zones', staff, wrap(async (req, res) => {
  const { name, code, description, household_count, elevation_m } = req.body || {};
  if (!name || !code) return res.status(400).json({ error: 'Zone name and code are required' });
  try {
    const info = await db.prepare(`INSERT INTO zones (name, code, description, household_count, elevation_m, created_at)
      VALUES (?,?,?,?,?,?)`).run(name.trim(), code.trim().toUpperCase(), description || null,
      Number(household_count) || 0, elevation_m ? Number(elevation_m) : null, now());
    await audit(req.user.id, 'create', 'zone', info.lastInsertRowid, name);
    res.status(201).json({ zone: await db.prepare('SELECT * FROM zones WHERE id = ?').get(info.lastInsertRowid) });
  } catch (e) {
    if (isUniqueViolation(e)) return res.status(409).json({ error: 'That zone code is already in use' });
    throw e;
  }
}));

router.patch('/zones/:id', staff, wrap(async (req, res) => {
  const zone = await db.prepare('SELECT * FROM zones WHERE id = ?').get(req.params.id);
  if (!zone) return res.status(404).json({ error: 'Zone not found' });
  const { name, code, description, household_count, elevation_m } = req.body || {};
  await db.prepare(`UPDATE zones SET name = COALESCE(?,name), code = COALESCE(?,code), description = COALESCE(?,description),
      household_count = COALESCE(?,household_count), elevation_m = COALESCE(?,elevation_m) WHERE id = ?`)
    .run(name ?? null, code ? String(code).toUpperCase() : null, description ?? null,
      household_count != null ? Number(household_count) : null,
      elevation_m != null ? Number(elevation_m) : null, zone.id);
  await audit(req.user.id, 'update', 'zone', zone.id, name || zone.name);
  res.json({ zone: await db.prepare('SELECT * FROM zones WHERE id = ?').get(zone.id) });
}));

router.delete('/zones/:id', isAdmin, wrap(async (req, res) => {
  const zone = await db.prepare('SELECT * FROM zones WHERE id = ?').get(req.params.id);
  if (!zone) return res.status(404).json({ error: 'Zone not found' });
  await db.prepare('DELETE FROM zones WHERE id = ?').run(zone.id);
  await audit(req.user.id, 'delete', 'zone', zone.id, zone.name);
  res.json({ ok: true, id: Number(zone.id) });
}));

/* --------------------------------------------------------------- devices --- */

router.get('/devices', requireAuth, wrap(async (req, res) => {
  const rows = await db.prepare(`SELECT d.*, z.name AS zone_name FROM devices d LEFT JOIN zones z ON z.id = d.zone_id ORDER BY d.name`).all();
  const latest = db.prepare('SELECT * FROM readings WHERE device_id = ? ORDER BY recorded_at DESC LIMIT 1');
  const devices = await Promise.all(rows.map(async (d) => ({
    ...scrubDevice(d, req.user.role),
    reading: (await latest.get(d.id)) || null,
    valves: await valvesForDevice(d.id)
  })));
  res.json({ devices });
}));

router.get('/devices/:id', requireAuth, wrap(async (req, res) => {
  const d = await db.prepare(`SELECT d.*, z.name AS zone_name FROM devices d LEFT JOIN zones z ON z.id = d.zone_id WHERE d.id = ?`).get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Device not found' });
  const readings = await db.prepare('SELECT * FROM readings WHERE device_id = ? ORDER BY recorded_at DESC LIMIT 120').all(d.id);
  const alerts = await db.prepare('SELECT * FROM alerts WHERE device_id = ? ORDER BY created_at DESC LIMIT 25').all(d.id);
  res.json({ device: { ...scrubDevice(d, req.user.role), valves: await valvesForDevice(d.id) }, readings, alerts });
}));

router.post('/devices', staff, wrap(async (req, res) => {
  const { name, code, zone_id, location, firmware, ip_address, status, notes } = req.body || {};
  if (!name || !code) return res.status(400).json({ error: 'Device name and code are required' });
  const apiKey = crypto.randomBytes(18).toString('hex');
  try {
    const info = await db.prepare(`INSERT INTO devices (name, code, zone_id, location, firmware, ip_address, status, api_key, last_seen, installed_at, notes, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(name.trim(), code.trim().toUpperCase(),
      zone_id ? Number(zone_id) : null, location || null, firmware || '1.0.0', ip_address || null,
      status || 'online', apiKey, now(), now(), notes || null, now());
    const deviceId = info.lastInsertRowid;
    // every node ships with one mains isolation valve
    await db.prepare(`INSERT INTO valves (device_id, name, state, mode, auto_shutoff, created_at) VALUES (?,?,?,?,1,?)`)
      .run(deviceId, `${name.trim()} — mains isolation valve`, 'open', 'auto', now());
    await audit(req.user.id, 'create', 'device', deviceId, name);
    res.status(201).json({ device: await db.prepare('SELECT * FROM devices WHERE id = ?').get(deviceId) });
  } catch (e) {
    if (isUniqueViolation(e)) return res.status(409).json({ error: 'That device code is already in use' });
    throw e;
  }
}));

router.patch('/devices/:id', staff, wrap(async (req, res) => {
  const d = await db.prepare('SELECT * FROM devices WHERE id = ?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Device not found' });
  const { name, code, zone_id, location, firmware, ip_address, status, notes } = req.body || {};
  await db.prepare(`UPDATE devices SET name = COALESCE(?,name), code = COALESCE(?,code), zone_id = COALESCE(?,zone_id),
      location = COALESCE(?,location), firmware = COALESCE(?,firmware), ip_address = COALESCE(?,ip_address),
      status = COALESCE(?,status), notes = COALESCE(?,notes) WHERE id = ?`)
    .run(name ?? null, code ? String(code).toUpperCase() : null,
      zone_id !== undefined ? (zone_id ? Number(zone_id) : null) : null,
      location ?? null, firmware ?? null, ip_address ?? null, status ?? null, notes ?? null, d.id);
  await audit(req.user.id, 'update', 'device', d.id, name || d.name);
  res.json({ device: await db.prepare('SELECT * FROM devices WHERE id = ?').get(d.id) });
}));

router.post('/devices/:id/rotate-key', isAdmin, wrap(async (req, res) => {
  const d = await db.prepare('SELECT * FROM devices WHERE id = ?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Device not found' });
  const apiKey = crypto.randomBytes(18).toString('hex');
  await db.prepare('UPDATE devices SET api_key = ? WHERE id = ?').run(apiKey, d.id);
  await audit(req.user.id, 'rotate-key', 'device', d.id, d.name);
  res.json({ api_key: apiKey });
}));

router.delete('/devices/:id', isAdmin, wrap(async (req, res) => {
  const d = await db.prepare('SELECT * FROM devices WHERE id = ?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Device not found' });
  await db.prepare('DELETE FROM devices WHERE id = ?').run(d.id);
  await audit(req.user.id, 'delete', 'device', d.id, d.name);
  res.json({ ok: true, id: Number(d.id) });
}));

/* -------------------------------------------------------------- readings --- */

router.get('/readings', requireAuth, wrap(async (req, res) => {
  const { device_id, status, limit } = req.query;
  const clauses = [];
  const params = [];
  if (device_id) { clauses.push('r.device_id = ?'); params.push(Number(device_id)); }
  if (status) { clauses.push('r.status = ?'); params.push(String(status)); }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = await db.prepare(`SELECT r.*, d.name AS device_name, d.code AS device_code, z.name AS zone_name
    FROM readings r LEFT JOIN devices d ON d.id = r.device_id LEFT JOIN zones z ON z.id = d.zone_id
    ${where} ORDER BY r.recorded_at DESC LIMIT ?`).all(...params, Math.min(Number(limit) || 60, 500));
  res.json({ readings: rows });
}));

// Ingest endpoint for the ESP32 nodes.
// Devices authenticate with the X-API-Key issued at provisioning. Signed-in staff may also log a
// manual sample for a device by code from the dashboard. A device code on its own is NOT a credential
// (the original version accepted it, which let anyone inject readings and trigger valve shut-offs).
router.post('/readings', wrap(async (req, res) => {
  const key = req.headers['x-api-key'] || (req.body && req.body.api_key);
  const incoming = req.body || {};
  let device;
  let source = 'device';
  if (key) {
    device = await db.prepare('SELECT * FROM devices WHERE api_key = ?').get(String(key));
  } else {
    const user = await userFromRequest(req);
    if (user && (user.role === 'admin' || user.role === 'operator') && incoming.device_code) {
      device = await db.prepare('SELECT * FROM devices WHERE code = ?').get(String(incoming.device_code).toUpperCase());
      source = 'manual';
    }
  }
  if (!device) return res.status(401).json({ error: 'Unknown device credentials. Send the X-API-Key header issued at provisioning.' });

  const turbidity = Number(incoming.turbidity_ntu ?? incoming.turbidity);
  const tds = Number(incoming.tds_ppm ?? incoming.tds);
  const ph = Number(incoming.ph ?? incoming.pH);
  if (![turbidity, tds, ph].every((n) => Number.isFinite(n))) {
    return res.status(400).json({ error: 'Body must include numeric turbidity_ntu, tds_ppm and ph' });
  }
  const payload = {
    turbidity_ntu: turbidity, tds_ppm: tds, ph,
    temperature_c: Number.isFinite(Number(incoming.temperature_c)) ? Number(incoming.temperature_c) : null
  };
  const analysis = await classify(payload);
  let recordedAt = now();
  if (incoming.recorded_at) {
    const t = new Date(incoming.recorded_at);
    if (Number.isNaN(t.getTime())) return res.status(400).json({ error: 'recorded_at must be a valid ISO-8601 timestamp' });
    recordedAt = t.toISOString();
  }
  const info = await db.prepare(`INSERT INTO readings (device_id, turbidity_ntu, tds_ppm, ph, temperature_c, status, source, recorded_at)
    VALUES (?,?,?,?,?,?,?,?)`).run(device.id, turbidity, tds, ph, payload.temperature_c, analysis.status,
    source, recordedAt);
  await db.prepare('UPDATE devices SET last_seen = ?, status = ? WHERE id = ?')
    .run(now(), device.status === 'maintenance' ? 'maintenance' : 'online', device.id);

  await raiseAlerts(device, device.zone_id, analysis);
  await autoResolve(device.id, analysis);
  const shutoffs = await maybeAutoShutoff(device.id, analysis, null);

  const valveState = (await valvesForDevice(device.id)).map((v) => ({ id: v.id, name: v.name, state: v.state, mode: v.mode }));
  res.status(201).json({
    ok: true,
    reading: await db.prepare('SELECT * FROM readings WHERE id = ?').get(info.lastInsertRowid),
    analysis,
    valves: valveState,
    auto_shutoff: shutoffs,
    // what the ESP32 should drive on the tri-colour lamp
    lamp: { green: analysis.status === 'green', amber: analysis.status === 'amber', red: analysis.status === 'red' }
  });
}));

/* ---------------------------------------------------------------- valves --- */

router.get('/valves', requireAuth, wrap(async (req, res) => {
  const rows = await db.prepare(`SELECT v.*, d.name AS device_name, d.code AS device_code, z.name AS zone_name
    FROM valves v LEFT JOIN devices d ON d.id = v.device_id LEFT JOIN zones z ON z.id = d.zone_id ORDER BY d.name, v.name`).all();
  res.json({ valves: rows });
}));

router.post('/valves', staff, wrap(async (req, res) => {
  const { device_id, name, state, mode, auto_shutoff, actuator, driver } = req.body || {};
  if (!device_id || !name) return res.status(400).json({ error: 'Device and valve name are required' });
  const device = await db.prepare('SELECT * FROM devices WHERE id = ?').get(Number(device_id));
  if (!device) return res.status(400).json({ error: 'That device does not exist' });
  const info = await db.prepare(`INSERT INTO valves (device_id, name, state, mode, auto_shutoff, actuator, driver, last_action_at, last_action_by, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(device.id, name.trim(), state === 'closed' ? 'closed' : 'open',
    mode === 'manual' ? 'manual' : 'auto', auto_shutoff ? 1 : 0,
    actuator || '12V DC motorised ball valve (PVC)', driver || 'L298N H-bridge', now(), req.user.id, now());
  await audit(req.user.id, 'create', 'valve', info.lastInsertRowid, name);
  res.status(201).json({ valve: await db.prepare('SELECT * FROM valves WHERE id = ?').get(info.lastInsertRowid) });
}));

router.patch('/valves/:id', staff, wrap(async (req, res) => {
  const v = await db.prepare('SELECT * FROM valves WHERE id = ?').get(req.params.id);
  if (!v) return res.status(404).json({ error: 'Valve not found' });
  const { name, state, mode, auto_shutoff, actuator, driver } = req.body || {};
  const nextState = state === 'open' || state === 'closed' ? state : v.state;
  await db.prepare(`UPDATE valves SET name = COALESCE(?,name), state = ?, mode = COALESCE(?,mode),
      auto_shutoff = COALESCE(?,auto_shutoff), actuator = COALESCE(?,actuator), driver = COALESCE(?,driver),
      last_action_at = ?, last_action_by = ? WHERE id = ?`)
    .run(name ?? null, nextState, mode ?? null,
      auto_shutoff === undefined ? null : (auto_shutoff ? 1 : 0),
      actuator ?? null, driver ?? null,
      nextState !== v.state ? now() : v.last_action_at, req.user.id, v.id);
  if (nextState !== v.state) {
    await audit(req.user.id, 'valve-' + nextState, 'valve', v.id, `${v.name} → ${nextState}`);
  }
  res.json({ valve: await db.prepare('SELECT * FROM valves WHERE id = ?').get(v.id) });
}));

router.delete('/valves/:id', isAdmin, wrap(async (req, res) => {
  const v = await db.prepare('SELECT * FROM valves WHERE id = ?').get(req.params.id);
  if (!v) return res.status(404).json({ error: 'Valve not found' });
  await db.prepare('DELETE FROM valves WHERE id = ?').run(v.id);
  await audit(req.user.id, 'delete', 'valve', v.id, v.name);
  res.json({ ok: true, id: Number(v.id) });
}));

/* ---------------------------------------------------------------- alerts --- */

router.get('/alerts', requireAuth, wrap(async (req, res) => {
  const { status, severity } = req.query;
  const clauses = [];
  const params = [];
  if (status && status !== 'all') { clauses.push('a.status = ?'); params.push(String(status)); }
  if (severity && severity !== 'all') { clauses.push('a.severity = ?'); params.push(String(severity)); }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = await db.prepare(`SELECT a.*, d.name AS device_name, d.code AS device_code, z.name AS zone_name,
      u.name AS acknowledged_by_name, ru.name AS resolved_by_name
    FROM alerts a LEFT JOIN devices d ON d.id = a.device_id LEFT JOIN zones z ON z.id = a.zone_id
    LEFT JOIN users u ON u.id = a.acknowledged_by LEFT JOIN users ru ON ru.id = a.resolved_by
    ${where} ORDER BY a.created_at DESC LIMIT 200`).all(...params);
  res.json({ alerts: rows });
}));

router.post('/alerts', staff, wrap(async (req, res) => {
  const { device_id, zone_id, severity, parameter, message } = req.body || {};
  if (!message || !parameter) return res.status(400).json({ error: 'Parameter and message are required' });
  const info = await db.prepare(`INSERT INTO alerts (device_id, zone_id, severity, parameter, message, status, created_at)
    VALUES (?,?,?,?,?,'open',?)`).run(device_id ? Number(device_id) : null, zone_id ? Number(zone_id) : null,
    ['critical', 'warning', 'info'].includes(severity) ? severity : 'warning', parameter, message, now());
  await audit(req.user.id, 'create', 'alert', info.lastInsertRowid, message);
  res.status(201).json({ alert: await db.prepare('SELECT * FROM alerts WHERE id = ?').get(info.lastInsertRowid) });
}));

router.patch('/alerts/:id', staff, wrap(async (req, res) => {
  const a = await db.prepare('SELECT * FROM alerts WHERE id = ?').get(req.params.id);
  if (!a) return res.status(404).json({ error: 'Alert not found' });
  const { status, resolution_note, severity, message } = req.body || {};
  if (status === 'acknowledged') {
    await db.prepare(`UPDATE alerts SET status = 'acknowledged', acknowledged_by = ?, acknowledged_at = ? WHERE id = ?`)
      .run(req.user.id, now(), a.id);
    await audit(req.user.id, 'acknowledge', 'alert', a.id, a.message);
  } else if (status === 'resolved') {
    await db.prepare(`UPDATE alerts SET status = 'resolved', resolved_by = ?, resolved_at = ?, resolution_note = COALESCE(?, resolution_note) WHERE id = ?`)
      .run(req.user.id, now(), resolution_note || null, a.id);
    await audit(req.user.id, 'resolve', 'alert', a.id, a.message);
  } else if (status === 'open') {
    await db.prepare(`UPDATE alerts SET status = 'open', acknowledged_by = NULL, acknowledged_at = NULL, resolved_by = NULL, resolved_at = NULL WHERE id = ?`).run(a.id);
    await audit(req.user.id, 'reopen', 'alert', a.id, a.message);
  }
  if (severity && ['critical', 'warning', 'info'].includes(severity)) {
    await db.prepare('UPDATE alerts SET severity = ? WHERE id = ?').run(severity, a.id);
  }
  if (message) await db.prepare('UPDATE alerts SET message = ? WHERE id = ?').run(message, a.id);
  res.json({ alert: await db.prepare('SELECT * FROM alerts WHERE id = ?').get(a.id) });
}));

router.delete('/alerts/:id', isAdmin, wrap(async (req, res) => {
  const a = await db.prepare('SELECT * FROM alerts WHERE id = ?').get(req.params.id);
  if (!a) return res.status(404).json({ error: 'Alert not found' });
  await db.prepare('DELETE FROM alerts WHERE id = ?').run(a.id);
  await audit(req.user.id, 'delete', 'alert', a.id, a.message);
  res.json({ ok: true, id: Number(a.id) });
}));

/* ------------------------------------------------------------------ users --- */

router.get('/users', isAdmin, wrap(async (req, res) => {
  const rows = await db.prepare(`SELECT u.id, u.name, u.email, u.role, u.phone, u.unit, u.zone_id, u.active, u.created_at,
      z.name AS zone_name FROM users u LEFT JOIN zones z ON z.id = u.zone_id ORDER BY u.name`).all();
  res.json({ users: rows });
}));

router.post('/users', isAdmin, wrap(async (req, res) => {
  const { name, email, password, role, phone, unit, zone_id } = req.body || {};
  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and password are required' });
  if (String(password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
  const { hash, salt } = hashPassword(password);
  try {
    const info = await db.prepare(`INSERT INTO users (name, email, password_hash, salt, role, phone, unit, zone_id, active, created_at)
      VALUES (?,?,?,?,?,?,?,?,1,?)`).run(name.trim(), String(email).trim().toLowerCase(), hash, salt,
      ['admin', 'operator', 'resident'].includes(role) ? role : 'resident', phone || null, unit || null,
      zone_id ? Number(zone_id) : null, now());
    await audit(req.user.id, 'create', 'user', info.lastInsertRowid, email);
    res.status(201).json({ user: await db.prepare(`SELECT ${PUBLIC_USER_COLS} FROM users WHERE id = ?`).get(info.lastInsertRowid) });
  } catch (e) {
    if (isUniqueViolation(e)) return res.status(409).json({ error: 'An account with that email already exists' });
    throw e;
  }
}));

router.patch('/users/:id', isAdmin, wrap(async (req, res) => {
  const u = await db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'User not found' });
  const { name, email, role, phone, unit, zone_id, active, password } = req.body || {};
  if (password) {
    if (String(password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
    const { hash, salt } = hashPassword(password);
    await db.prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?').run(hash, salt, u.id);
  }
  await db.prepare(`UPDATE users SET name = COALESCE(?,name), email = COALESCE(?,email), role = COALESCE(?,role),
      phone = COALESCE(?,phone), unit = COALESCE(?,unit), zone_id = COALESCE(?,zone_id), active = COALESCE(?,active) WHERE id = ?`)
    .run(name ?? null, email ? String(email).toLowerCase() : null,
      role && ['admin', 'operator', 'resident'].includes(role) ? role : null,
      phone ?? null, unit ?? null,
      zone_id !== undefined ? (zone_id ? Number(zone_id) : null) : null,
      active === undefined ? null : (active ? 1 : 0), u.id);
  await audit(req.user.id, 'update', 'user', u.id, email || u.email);
  res.json({ user: await db.prepare(`SELECT ${PUBLIC_USER_COLS} FROM users WHERE id = ?`).get(u.id) });
}));

router.delete('/users/:id', isAdmin, wrap(async (req, res) => {
  const u = await db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'User not found' });
  if (u.id === req.user.id) return res.status(400).json({ error: 'You cannot delete your own account' });
  await db.prepare('DELETE FROM users WHERE id = ?').run(u.id);
  await audit(req.user.id, 'delete', 'user', u.id, u.email);
  res.json({ ok: true, id: Number(u.id) });
}));

/* ----------------------------------------------------------------- orders --- */

const ORDER_STATUSES = ['pending', 'confirmed', 'dispatched', 'delivered', 'cancelled'];

function orderScope(req) {
  if (req.user.role === 'resident') return { clause: 'WHERE o.user_id = ?', params: [req.user.id] };
  return { clause: '', params: [] };
}

router.get('/orders', requireAuth, wrap(async (req, res) => {
  const { clause, params } = orderScope(req);
  const rows = await db.prepare(`SELECT o.*, u.name AS user_name, u.email AS user_email, z.name AS zone_name
    FROM orders o LEFT JOIN users u ON u.id = o.user_id LEFT JOIN zones z ON z.id = o.zone_id
    ${clause} ORDER BY o.created_at DESC`).all(...params);
  res.json({ orders: rows });
}));

router.post('/orders', requireAuth, wrap(async (req, res) => {
  const { item, quantity, unit_price, zone_id, delivery_window, contact_phone, notes, user_id } = req.body || {};
  if (!item) return res.status(400).json({ error: 'Choose an item to order' });
  const owner = req.user.role === 'resident' ? req.user.id : (user_id ? Number(user_id) : req.user.id);
  const ref = 'LRB-' + Date.now().toString(36).toUpperCase().slice(-5) + '-' + crypto.randomBytes(2).toString('hex').toUpperCase();
  const info = await db.prepare(`INSERT INTO orders (ref, user_id, zone_id, item, quantity, unit_price, status, delivery_window, contact_phone, notes, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(ref, owner,
    zone_id ? Number(zone_id) : (req.user.zone_id || null), item.trim(),
    Math.max(1, Number(quantity) || 1), Math.max(0, Number(unit_price) || 0),
    req.user.role === 'resident' ? 'pending' : 'confirmed',
    delivery_window || 'Weekday mornings (08:00 – 12:00)', contact_phone || null, notes || null, now(), now());
  await audit(req.user.id, 'create', 'order', info.lastInsertRowid, ref);
  res.status(201).json({ order: await db.prepare('SELECT * FROM orders WHERE id = ?').get(info.lastInsertRowid) });
}));

router.patch('/orders/:id', requireAuth, wrap(async (req, res) => {
  const o = await db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  if (req.user.role === 'resident') {
    if (o.user_id !== req.user.id) return res.status(403).json({ error: 'You can only edit your own orders' });
    if (o.status !== 'pending') return res.status(400).json({ error: 'Only pending orders can be edited' });
  }
  const { item, quantity, unit_price, status, delivery_window, contact_phone, notes } = req.body || {};
  let nextStatus = o.status;
  if (status && ORDER_STATUSES.includes(status)) {
    if (req.user.role === 'resident' && status !== 'cancelled') {
      return res.status(403).json({ error: 'Residents can only cancel an order' });
    }
    nextStatus = status;
  }
  await db.prepare(`UPDATE orders SET item = COALESCE(?,item), quantity = COALESCE(?,quantity), unit_price = COALESCE(?,unit_price),
      status = ?, delivery_window = COALESCE(?,delivery_window), contact_phone = COALESCE(?,contact_phone),
      notes = COALESCE(?,notes), updated_at = ? WHERE id = ?`)
    .run(item ?? null, quantity != null ? Math.max(1, Number(quantity)) : null,
      unit_price != null ? Math.max(0, Number(unit_price)) : null, nextStatus,
      delivery_window ?? null, contact_phone ?? null, notes ?? null, now(), o.id);
  await audit(req.user.id, 'update', 'order', o.id, `${o.ref} → ${nextStatus}`);
  res.json({ order: await db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id) });
}));

router.delete('/orders/:id', requireAuth, wrap(async (req, res) => {
  const o = await db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  if (req.user.role !== 'admin' && o.user_id !== req.user.id) return res.status(403).json({ error: 'You can only delete your own orders' });
  await db.prepare('DELETE FROM orders WHERE id = ?').run(o.id);
  await audit(req.user.id, 'delete', 'order', o.id, o.ref);
  res.json({ ok: true, id: Number(o.id) });
}));

/* -------------------------------------------------------- settings & logs --- */

router.get('/settings', requireAuth, wrap(async (req, res) => {
  res.json({
    thresholds: await thresholds(),
    site: await getSetting('site', DEFAULT_SITE),
    simulator: await getSetting('simulator', { enabled: false })
  });
}));

router.patch('/settings', isAdmin, wrap(async (req, res) => {
  const { thresholds: t, site, simulator } = req.body || {};
  if (t) {
    const merged = { ...DEFAULT_THRESHOLDS, ...(await getSetting('thresholds', DEFAULT_THRESHOLDS)) };
    for (const key of ['turbidity', 'tds', 'ph']) {
      if (t[key] && typeof t[key] === 'object') merged[key] = { ...merged[key], ...t[key] };
    }
    await setSetting('thresholds', merged);
  }
  if (site && typeof site === 'object') await setSetting('site', { ...(await getSetting('site', DEFAULT_SITE)), ...site });
  if (simulator && typeof simulator === 'object') await setSetting('simulator', { ...(await getSetting('simulator', { enabled: false })), ...simulator });
  await audit(req.user.id, 'update', 'settings', null, 'Thresholds / site settings updated');
  res.json({ thresholds: await thresholds(), site: await getSetting('site', DEFAULT_SITE), simulator: await getSetting('simulator', { enabled: false }) });
}));

router.get('/audit', staff, wrap(async (req, res) => {
  const rows = await db.prepare(`SELECT a.*, u.name AS user_name, u.role AS user_role FROM audit_log a
    LEFT JOIN users u ON u.id = a.user_id ORDER BY a.created_at DESC LIMIT 100`).all();
  res.json({ entries: rows });
}));

router.post('/simulate', staff, wrap(async (req, res) => {
  const ticks = Math.min(Math.max(Number(req.body && req.body.ticks) || 1, 1), 50);
  for (let i = 0; i < ticks; i += 1) await simulateTick({ actorId: req.user.id });
  res.json({ ok: true, ticks });
}));

module.exports = router;
