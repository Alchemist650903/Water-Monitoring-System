'use strict';
const crypto = require('crypto');
const { db, now, setSetting, DEFAULT_THRESHOLDS, DEFAULT_SITE } = require('./db');
const { hashPassword } = require('./auth');
const { backfill } = require('./simulator');

const force = process.argv.includes('--force');

// Demo accounts get random passwords (printed once at the end of a seed run) so a public deployment
// never ships with credentials that are published in the repository. Set SEED_PASSWORD to force one.
const genPassword = () => process.env.SEED_PASSWORD || crypto.randomBytes(9).toString('base64url');

async function wipe() {
  await db.prepare(`TRUNCATE audit_log, sessions, orders, alerts, readings, valves, devices, users, zones, settings RESTART IDENTITY CASCADE`).run();
}

const ZONES = [
  { name: 'Lurambi Central', code: 'LRB-C', description: 'Estate centre — administration block, clinic and the main kiosk.', household_count: 148, elevation_m: 1524 },
  { name: 'Shieywe Ridge', code: 'LRB-SH', description: 'Upper ridge terraces served by the elevated 10,000 L tank.', household_count: 96, elevation_m: 1566 },
  { name: 'Kefinco Flats', code: 'LRB-KF', description: 'Four-storey apartment block with a rooftop break tank.', household_count: 212, elevation_m: 1531 },
  { name: 'Bukhungu End', code: 'LRB-BK', description: 'North-east cul-de-sac nearest the river intake and booster pump.', household_count: 74, elevation_m: 1512 },
  { name: 'Mahiakalo Lane', code: 'LRB-MH', description: 'Southern lane with the new borehole and treatment shed.', household_count: 118, elevation_m: 1541 }
];

const DEVICES = [
  { name: 'River Intake Node', code: 'LRB-N01', zone: 'LRB-BK', location: 'Raw intake, Lurambi stream weir', firmware: '1.4.2', ip: '10.24.6.11', status: 'online', notes: 'Submerged turbidity probe downstream of the coarse screen.' },
  { name: 'Borehole Head Node', code: 'LRB-N02', zone: 'LRB-MH', location: 'Borehole BH-2 headworks, treatment shed', firmware: '1.4.2', ip: '10.24.6.12', status: 'online', notes: 'TDS module calibrated 12 Nov 2026.' },
  { name: 'Shieywe Tank Node', code: 'LRB-N03', zone: 'LRB-SH', location: '10,000 L elevated tank outlet', firmware: '1.3.9', ip: '10.24.6.13', status: 'online', notes: 'Valve actuator on the tank outlet riser.' },
  { name: 'Kefinco Riser Node', code: 'LRB-N04', zone: 'LRB-KF', location: 'Ground-floor riser cupboard, Block B', firmware: '1.4.2', ip: '10.24.6.14', status: 'online', notes: 'Feeds 212 flats — critical for household safety.' },
  { name: 'Central Kiosk Node', code: 'LRB-N05', zone: 'LRB-C', location: 'Main kiosk dispensing point', firmware: '1.4.2', ip: '10.24.6.15', status: 'online', notes: 'Traffic-light lamp mounted above the kiosk window.' },
  { name: 'Clinic Tap Node', code: 'LRB-N06', zone: 'LRB-C', location: 'Estate clinic washroom tap', firmware: '1.2.8', ip: '10.24.6.16', status: 'maintenance', notes: 'pH probe replaced — awaiting recalibration with buffer 7.' },
  { name: 'Bukhungu Booster Node', code: 'LRB-N07', zone: 'LRB-BK', location: 'Booster pump discharge manifold', firmware: '1.4.1', ip: '10.24.6.17', status: 'online', notes: 'Shares chamber with the pressure transducer.' },
  { name: 'Mahiakalo Outlet Node', code: 'LRB-N08', zone: 'LRB-MH', location: 'Lane-end standpipe', firmware: '1.4.2', ip: '10.24.6.18', status: 'offline', notes: 'Solar charge controller tripping — technician scheduled.' }
];

const USERS = [
  { name: 'Amani Wekesa', email: 'admin@lurambi.ke', role: 'admin', phone: '+254 711 204 118', unit: 'Estate Office', zone: 'LRB-C' },
  { name: 'Grace Nasimiyu', email: 'operator@lurambi.ke', role: 'operator', phone: '+254 722 889 501', unit: 'Water Committee', zone: 'LRB-SH' },
  { name: 'Brian Shikuku', email: 'technician@lurambi.ke', role: 'operator', phone: '+254 733 441 092', unit: 'Field Maintenance', zone: 'LRB-MH' },
  { name: 'Faith Khaemba', email: 'resident@lurambi.ke', role: 'resident', phone: '+254 700 118 233', unit: 'House 42', zone: 'LRB-KF' },
  { name: 'Peter Mukhwana', email: 'peter.m@lurambi.ke', role: 'resident', phone: '+254 701 552 764', unit: 'House 17', zone: 'LRB-C' },
  { name: 'Zainab Awuor', email: 'zainab.a@lurambi.ke', role: 'resident', phone: '+254 705 903 118', unit: 'Flat B-12', zone: 'LRB-KF' },
  { name: 'Joseph Barasa', email: 'joseph.b@lurambi.ke', role: 'resident', phone: '+254 713 660 447', unit: 'House 08', zone: 'LRB-MH' },
  { name: 'Mercy Ayuma', email: 'mercy.a@lurambi.ke', role: 'resident', phone: '+254 716 330 902', unit: 'House 61', zone: 'LRB-SH' }
];

const ORDERS = [
  { email: 'resident@lurambi.ke', zone: 'LRB-KF', item: '20 L treated drinking water (refill)', quantity: 2, price: 120, status: 'delivered', window: 'Mon 24 Nov, 08:00 – 12:00', notes: 'Leave at the door if nobody is in.' },
  { email: 'resident@lurambi.ke', zone: 'LRB-KF', item: 'Water quality test kit (pH + TDS strips)', quantity: 1, price: 450, status: 'confirmed', window: 'Thu 04 Dec, 09:00 – 13:00', notes: null },
  { email: 'peter.m@lurambi.ke', zone: 'LRB-C', item: '20 L treated drinking water (refill)', quantity: 4, price: 120, status: 'pending', window: 'Fri 05 Dec, 08:00 – 12:00', notes: 'Call before arriving.' },
  { email: 'zainab.a@lurambi.ke', zone: 'LRB-KF', item: 'Household sediment pre-filter cartridge', quantity: 1, price: 850, status: 'dispatched', window: 'Wed 03 Dec, 14:00 – 17:00', notes: null },
  { email: 'joseph.b@lurambi.ke', zone: 'LRB-MH', item: '5 L emergency boil-water pack', quantity: 3, price: 90, status: 'cancelled', window: 'Tue 25 Nov, 08:00 – 12:00', notes: 'Supply restored — cancelled.' },
  { email: 'mercy.a@lurambi.ke', zone: 'LRB-SH', item: 'PVC valve maintenance visit', quantity: 1, price: 0, status: 'confirmed', window: 'Thu 04 Dec, 13:00 – 17:00', notes: 'Squeaking gate valve at the tank.' },
  { email: 'operator@lurambi.ke', zone: 'LRB-C', item: 'Bulk 200 L potable tanker delivery', quantity: 1, price: 3500, status: 'confirmed', window: 'Wed 03 Dec, 07:00 – 10:00', notes: 'For the clinic reserve tank.' }
];

async function run() {
  const existing = (await db.prepare('SELECT COUNT(*) c FROM users').get()).c;
  if (existing > 0 && !force) {
    console.log('[seed] database already populated — pass --force to reseed');
    return;
  }
  await wipe();
  const credentials = [];

  const zoneIds = {};
  const insertZone = db.prepare('INSERT INTO zones (name, code, description, household_count, elevation_m, created_at) VALUES (?,?,?,?,?,?)');
  for (const z of ZONES) {
    const info = await insertZone.run(z.name, z.code, z.description, z.household_count, z.elevation_m, now());
    zoneIds[z.code] = info.lastInsertRowid;
  }

  const insertUser = db.prepare(`INSERT INTO users (name, email, password_hash, salt, role, phone, unit, zone_id, active, created_at)
    VALUES (?,?,?,?,?,?,?,?,1,?)`);
  const userIds = {};
  for (const u of USERS) {
    const password = genPassword();
    credentials.push({ role: u.role, name: u.name, email: u.email, password });
    const { hash, salt } = hashPassword(password);
    const info = await insertUser.run(u.name, u.email, hash, salt, u.role, u.phone, u.unit, zoneIds[u.zone] || null, now());
    userIds[u.email] = info.lastInsertRowid;
  }

  const insertDevice = db.prepare(`INSERT INTO devices (name, code, zone_id, location, firmware, ip_address, status, api_key, last_seen, installed_at, notes, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  const insertValve = db.prepare(`INSERT INTO valves (device_id, name, state, mode, auto_shutoff, actuator, driver, last_action_at, last_action_by, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`);

  const devices = [];
  let dayOffset = 220;
  for (const d of DEVICES) {
    const apiKey = crypto.randomBytes(18).toString('hex');
    const installed = new Date(Date.now() - dayOffset * 864e5).toISOString();
    dayOffset -= 24;
    const info = await insertDevice.run(d.name, d.code, zoneIds[d.zone], d.location, d.firmware, d.ip,
      d.status, apiKey, d.status === 'offline' ? new Date(Date.now() - 5.5 * 3600e3).toISOString() : now(),
      installed, d.notes, installed);
    const device = await db.prepare('SELECT * FROM devices WHERE id = ?').get(info.lastInsertRowid);
    devices.push(device);

    const isIntake = d.code === 'LRB-N01';
    await insertValve.run(device.id,
      isIntake ? `${d.name} — intake isolation valve` : `${d.name} — mains isolation valve`,
      'open', d.status === 'maintenance' ? 'manual' : 'auto', 1,
      isIntake ? '12V DC motorised gate valve (PVC)' : '12V DC motorised ball valve (PVC)',
      'L298N dual H-bridge', now(), userIds['operator@lurambi.ke'], installed);
  }

  // second valve for the intake so the valve table isn't trivially one-per-device
  const n01 = devices.find((d) => d.code === 'LRB-N01');
  if (n01) {
    await insertValve.run(n01.id, 'River Intake Node — bypass flush valve', 'closed', 'manual', 0,
      'Manual PVC gate valve', 'L298N dual H-bridge', now(), userIds['technician@lurambi.ke'], now());
  }
  const n04 = devices.find((d) => d.code === 'LRB-N04');
  if (n04) {
    await insertValve.run(n04.id, 'Kefinco Riser Node — rooftop break-tank inlet', 'open', 'auto', 1,
      '12V DC motorised ball valve (PVC)', 'L298N dual H-bridge', now(), userIds['operator@lurambi.ke'], now());
  }

  // 30 h of history at 30-minute resolution for every device that is not offline
  for (const device of devices) {
    if (device.status === 'offline') {
      await backfill(device, 5.5, 30);
      continue;
    }
    await backfill(device, 30, 30);
  }

  // a few already-resolved alerts so the history table looks lived-in
  const resolvedSamples = [
    { code: 'LRB-N01', param: 'turbidity', sev: 'critical', msg: 'Turbidity breached the unsafe limit at River Intake Node: 18.4 NTU (limit 10 NTU).', note: 'Backwashed the coarse screen and cleared sediment build-up.', by: 'operator@lurambi.ke', hoursAgo: 19 },
    { code: 'LRB-N04', param: 'ph', sev: 'warning', msg: 'pH left the safe range at Kefinco Riser Node: 6.28 pH (limit 6.5 pH).', note: 'Dosing pump recalibrated; verified with buffer 7.0.', by: 'technician@lurambi.ke', hoursAgo: 12 },
    { code: 'LRB-N07', param: 'tds', sev: 'warning', msg: 'Total Dissolved Solids left the safe range at Bukhungu Booster Node: 742 ppm (limit 500 ppm).', note: 'Flushed the line after a borehole draw change.', by: 'operator@lurambi.ke', hoursAgo: 7 },
    { code: 'LRB-N06', param: 'valve', sev: 'info', msg: 'Clinic Tap Node put into maintenance mode for pH probe replacement.', note: 'Probe replaced, recalibration scheduled.', by: 'technician@lurambi.ke', hoursAgo: 3 }
  ];
  const insertAlert = db.prepare(`INSERT INTO alerts (device_id, zone_id, severity, parameter, message, status, acknowledged_by, acknowledged_at, resolved_by, resolved_at, resolution_note, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  for (const s of resolvedSamples) {
    const dev = await db.prepare('SELECT * FROM devices WHERE code = ?').get(s.code);
    if (!dev) continue;
    const created = new Date(Date.now() - s.hoursAgo * 3600e3).toISOString();
    const ack = new Date(Date.now() - (s.hoursAgo - 0.4) * 3600e3).toISOString();
    const res = new Date(Date.now() - (s.hoursAgo - 1) * 3600e3).toISOString();
    await insertAlert.run(dev.id, dev.zone_id, s.sev, s.param, s.msg, 'resolved',
      userIds[s.by], ack, userIds[s.by], res, s.note, created);
  }

  const insertOrder = db.prepare(`INSERT INTO orders (ref, user_id, zone_id, item, quantity, unit_price, status, delivery_window, contact_phone, notes, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  let dayBack = 12;
  for (const o of ORDERS) {
    const created = new Date(Date.now() - dayBack * 864e5).toISOString();
    dayBack -= 1.5;
    const ref = 'LRB-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    const user = await db.prepare('SELECT * FROM users WHERE email = ?').get(o.email);
    await insertOrder.run(ref, user ? user.id : null, zoneIds[o.zone] || null, o.item, o.quantity, o.price, o.status,
      o.window, user ? user.phone : null, o.notes, created, created);
  }

  const insertAudit = db.prepare('INSERT INTO audit_log (user_id, action, entity, entity_id, detail, created_at) VALUES (?,?,?,?,?,?)');
  await insertAudit.run(userIds['admin@lurambi.ke'], 'seed', 'system', null, 'Demo estate data provisioned', now());
  await insertAudit.run(userIds['operator@lurambi.ke'], 'update', 'settings', null, 'Thresholds reviewed against WHO GDWQ guidance', now());

  await setSetting('thresholds', DEFAULT_THRESHOLDS);
  await setSetting('site', DEFAULT_SITE);
  // demo data: keep the on-demand simulator on so the dashboard moves; switch it off in Settings for real nodes
  await setSetting('simulator', { enabled: true });

  const counts = {};
  for (const t of ['zones', 'devices', 'valves', 'readings', 'alerts', 'orders', 'users']) {
    counts[t] = (await db.prepare(`SELECT COUNT(*) c FROM ${t}`).get()).c;
  }
  console.log('[seed] complete', counts);
  console.log('\n[seed] demo accounts (shown once — store them now, change them after first sign-in):');
  for (const c of credentials) console.log(`  ${c.role.padEnd(9)} ${c.email.padEnd(26)} ${c.password}`);
  return { counts, credentials };
}

if (require.main === module) {
  run()
    .catch((e) => { console.error('[seed] failed:', e); process.exitCode = 1; })
    .finally(() => db.getPool().end());
}

module.exports = { run };
