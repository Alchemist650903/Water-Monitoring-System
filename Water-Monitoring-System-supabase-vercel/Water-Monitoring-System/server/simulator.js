'use strict';
const { db, now, getSetting } = require('./db');
const { classify, raiseAlerts, autoResolve, maybeAutoShutoff } = require('./safety');

// A small deterministic-ish noise source that keeps the demo believable.
const rnd = (min, max) => min + Math.random() * (max - min);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

const PROFILES = {
  intake: { ntu: 2.4, tds: 260, ph: 7.35, spread: { ntu: 1.4, tds: 60, ph: 0.25 } },
  borehole: { ntu: 1.6, tds: 385, ph: 7.5, spread: { ntu: 1.0, tds: 65, ph: 0.28 } },
  tank: { ntu: 3.1, tds: 320, ph: 7.2, spread: { ntu: 1.8, tds: 70, ph: 0.35 } },
  tap: { ntu: 3.6, tds: 350, ph: 7.1, spread: { ntu: 2.2, tds: 80, ph: 0.4 } },
  default: { ntu: 3, tds: 340, ph: 7.25, spread: { ntu: 1.6, tds: 70, ph: 0.3 } }
};

function profileFor(device) {
  const blob = `${device.name} ${device.code}`.toLowerCase();
  if (blob.includes('intake') || blob.includes('river')) return PROFILES.intake;
  if (blob.includes('bore') || blob.includes('well')) return PROFILES.borehole;
  if (blob.includes('tank') || blob.includes('reservoir')) return PROFILES.tank;
  if (blob.includes('tap') || blob.includes('outlet') || blob.includes('kiosk')) return PROFILES.tap;
  return PROFILES.default;
}

/**
 * Generate one plausible reading for a device. `eventChance` controls how often we
 * push the sample into amber/red territory so alerts actually happen in the demo.
 */
function sample(device, { eventChance = 0.05, at = new Date() } = {}) {
  const p = profileFor(device);
  const hour = at.getHours();
  // demand peaks ~07:00 and ~18:00 stir up sediment slightly
  const diurnal = Math.sin(((hour - 6) / 24) * Math.PI * 2) * 0.28;

  let ntu = p.ntu + diurnal + rnd(-p.spread.ntu, p.spread.ntu);
  let tds = p.tds + rnd(-p.spread.tds, p.spread.tds);
  let ph = p.ph + rnd(-p.spread.ph, p.spread.ph);

  if (Math.random() < eventChance) {
    const kind = Math.random();
    if (kind < 0.4) ntu += rnd(4, 14);            // runoff / sediment ingress
    else if (kind < 0.68) tds += rnd(200, 720);   // mineral / effluent spike
    else if (kind < 0.88) ph -= rnd(0.6, 1.9);    // acidic ingress
    else ph += rnd(0.8, 1.6);                     // alkaline ingress
  }

  return {
    turbidity_ntu: Math.round(clamp(ntu, 0.2, 60) * 10) / 10,
    tds_ppm: Math.round(clamp(tds, 40, 2400)),
    ph: Math.round(clamp(ph, 3.4, 11.2) * 100) / 100,
    temperature_c: Math.round(clamp(21 + diurnal * 3 + rnd(-1.4, 1.4), 16, 29) * 10) / 10
  };
}

const insertReading = db.prepare(`INSERT INTO readings (device_id, turbidity_ntu, tds_ppm, ph, temperature_c, status, source, recorded_at)
  VALUES (?,?,?,?,?,?,?,?)`);   // lazily executed — call `await insertReading.run(...)`

async function record(device, values, { source = 'device', at = new Date(), actorId = null } = {}) {
  const analysis = await classify(values);
  await insertReading.run(device.id, values.turbidity_ntu, values.tds_ppm, values.ph, values.temperature_c ?? null,
    analysis.status, source, at.toISOString());
  await db.prepare('UPDATE devices SET last_seen = ? WHERE id = ?').run(at.toISOString(), device.id);
  await raiseAlerts(device, device.zone_id, analysis);
  await autoResolve(device.id, analysis);
  await maybeAutoShutoff(device.id, analysis, actorId);
  return analysis;
}

/** One live tick: every online device reports; offline/maintenance nodes are skipped. */
async function simulateTick({ actorId = null } = {}) {
  const devices = await db.prepare(`SELECT * FROM devices WHERE status = 'online'`).all();
  const results = [];
  for (const device of devices) {
    const values = sample(device);
    const analysis = await record(device, values, { source: 'simulator', actorId });
    results.push({ device: device.code, status: analysis.status });
  }
  return results;
}

/** Historical backfill used by the seeder — one sample every 30 min for N hours. */
async function backfill(device, hours = 30, stepMinutes = 30) {
  const count = Math.floor((hours * 60) / stepMinutes);
  for (let i = count; i >= 0; i -= 1) {
    const at = new Date(Date.now() - i * stepMinutes * 60000);
    const values = sample(device, { eventChance: 0.035, at });
    const analysis = await classify(values);
    await insertReading.run(device.id, values.turbidity_ntu, values.tds_ppm, values.ph, values.temperature_c,
      analysis.status, 'simulator', at.toISOString());
  }
  const latest = await db.prepare('SELECT * FROM readings WHERE device_id = ? ORDER BY recorded_at DESC LIMIT 1').get(device.id);
  if (latest) {
    await db.prepare('UPDATE devices SET last_seen = ? WHERE id = ?').run(latest.recorded_at, device.id);
    const analysis = await classify(latest);
    await raiseAlerts(device, device.zone_id, analysis);
    await autoResolve(device.id, analysis);
  }
  return count;
}

/**
 * Serverless-friendly replacement for the old setInterval loop. Vercel functions only run while
 * handling a request, so instead of a background timer the dashboard calls this: if the demo
 * simulator is enabled and the newest simulated sample is older than `minGapMs`, run one tick.
 * Real ESP32 nodes post to /api/readings and are unaffected; switch the simulator off in Settings
 * once real hardware is reporting.
 */
async function maybeSimulate({ minGapMs = 30000 } = {}) {
  try {
    const cfg = await getSetting('simulator', { enabled: false });
    if (!cfg || cfg.enabled !== true) return false;
    const last = await db.prepare(`SELECT MAX(recorded_at) AS t FROM readings WHERE source = 'simulator'`).get();
    if (last && last.t && Date.now() - new Date(last.t).getTime() < minGapMs) return false;
    await simulateTick();
    return true;
  } catch (err) {
    console.error('[simulator] tick failed:', err.message);
    return false;
  }
}

module.exports = { sample, record, simulateTick, backfill, maybeSimulate, profileFor };
