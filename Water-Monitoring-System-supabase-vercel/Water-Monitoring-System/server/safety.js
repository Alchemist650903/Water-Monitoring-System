'use strict';
const { db, now, getSetting, DEFAULT_THRESHOLDS } = require('./db');

async function thresholds() {
  const t = await getSetting('thresholds', DEFAULT_THRESHOLDS);
  return { ...DEFAULT_THRESHOLDS, ...t };
}

/**
 * Traffic-light evaluation per WHO GDWQ-style bands.
 * Green = safe to drink. Amber = caution (boil / investigate). Red = unsafe.
 */
async function classify(reading) {
  const t = await thresholds();
  const { turbidity_ntu: ntu, tds_ppm: tds, ph } = reading;

  const turbidityBand = ntu <= t.turbidity.green_max ? 'green'
    : ntu <= t.turbidity.amber_max ? 'amber' : 'red';
  const tdsBand = tds <= t.tds.green_max ? 'green' : tds <= t.tds.amber_max ? 'amber' : 'red';
  const phBand = (ph >= t.ph.green_min && ph <= t.ph.green_max) ? 'green'
    : (ph >= t.ph.amber_min && ph <= t.ph.amber_max) ? 'amber' : 'red';

  const bands = [turbidityBand, tdsBand, phBand];
  const status = bands.includes('red') ? 'red' : bands.includes('amber') ? 'amber' : 'green';

  const issues = [];
  if (turbidityBand !== 'green') issues.push({ parameter: 'turbidity', band: turbidityBand, value: ntu, threshold: turbidityBand === 'amber' ? t.turbidity.green_max : t.turbidity.amber_max, unit: 'NTU' });
  if (tdsBand !== 'green') issues.push({ parameter: 'tds', band: tdsBand, value: tds, threshold: tdsBand === 'amber' ? t.tds.green_max : t.tds.amber_max, unit: 'ppm' });
  if (phBand !== 'green') {
    const above = ph > t.ph.green_max;
    issues.push({ parameter: 'ph', band: phBand, value: ph, threshold: above ? (phBand === 'amber' ? t.ph.green_max : t.ph.amber_max) : (phBand === 'amber' ? t.ph.green_min : t.ph.amber_min), unit: 'pH' });
  }

  return { status, bands: { turbidity: turbidityBand, tds: tdsBand, ph: phBand }, issues };
}

const PARAM_LABEL = { turbidity: 'Turbidity', tds: 'Total Dissolved Solids', ph: 'pH' };

async function raiseAlerts(device, zoneId, analysis) {
  const created = [];
  for (const issue of analysis.issues) {
    // de-duplicate: skip if an open/ack alert for the same device+parameter exists
    const existing = await db.prepare(`SELECT id FROM alerts WHERE device_id = ? AND parameter = ?
      AND status IN ('open','acknowledged') ORDER BY created_at DESC LIMIT 1`)
      .get(device.id, issue.parameter);
    if (existing) continue;
    const severity = issue.band === 'red' ? 'critical' : 'warning';
    const message = `${PARAM_LABEL[issue.parameter] || issue.parameter} ${issue.band === 'red' ? 'breached the unsafe limit' : 'left the safe range'} at ${device.name}: ${issue.value} ${issue.unit} (limit ${issue.threshold} ${issue.unit}).`;
    const info = await db.prepare(`INSERT INTO alerts (device_id, zone_id, severity, parameter, message, value, threshold, status, created_at)
      VALUES (?,?,?,?,?,?,?,'open',?)`)
      .run(device.id, zoneId || null, severity, issue.parameter, message, issue.value, issue.threshold, now());
    created.push(info.lastInsertRowid);
  }
  return created;
}

/**
 * Auto-shutoff: when a device reports RED and its valves are in auto mode with auto_shutoff
 * enabled, close them. Closing triggers a valve_events style alert (info) for traceability.
 */
async function maybeAutoShutoff(deviceId, analysis, actorId) {
  if (analysis.status !== 'red') return [];
  const valves = await db.prepare(`SELECT * FROM valves WHERE device_id = ? AND mode = 'auto' AND auto_shutoff = 1 AND state = 'open'`).all(deviceId);
  const actions = [];
  for (const v of valves) {
    await db.prepare(`UPDATE valves SET state = 'closed', last_action_at = ?, last_action_by = ? WHERE id = ?`)
      .run(now(), actorId || null, v.id);
    await db.prepare(`INSERT INTO alerts (device_id, zone_id, severity, parameter, message, status, created_at)
      VALUES (?,?,?,?,?,'open',?)`)
      .run(deviceId, null, 'critical', 'valve',
        `Auto-shutoff engaged: ${v.name} closed after a RED water-safety reading.`,
        now());
    actions.push(v.name);
  }
  return actions;
}

/** Close all open/acknowledged alerts whose parameter is back in bounds. */
async function autoResolve(deviceId, analysis) {
  const open = await db.prepare(`SELECT * FROM alerts WHERE device_id = ? AND status IN ('open','acknowledged') AND parameter IN ('turbidity','tds','ph')`).all(deviceId);
  const bands = analysis.bands;
  for (const a of open) {
    if (bands[a.parameter] === 'green') {
      await db.prepare(`UPDATE alerts SET status = 'resolved', resolved_at = ?, resolution_note = ? WHERE id = ?`)
        .run(now(), 'Auto-resolved: parameter returned to the safe range.', a.id);
    }
  }
}

async function valvesForDevice(deviceId) {
  return db.prepare('SELECT * FROM valves WHERE device_id = ? ORDER BY id').all(deviceId);
}

module.exports = { classify, raiseAlerts, maybeAutoShutoff, autoResolve, thresholds, PARAM_LABEL, valvesForDevice };
