/* ============================================================
   Page: API & documentation
   ============================================================ */
'use strict';
(function () {
  const A = window.Aqua;
  const { h, icon, fmtTime } = A;

  const ENDPOINTS = [
    ['POST', '/api/auth/login', 'Email + password → session cookie', 'public'],
    ['GET', '/api/auth/me', 'Current user and zone', 'auth'],
    ['GET', '/api/dashboard', 'Roll-up: counts, stats, devices, zones, trend', 'auth'],
    ['GET', '/api/devices', 'List sensor nodes with latest reading', 'auth'],
    ['POST', '/api/devices', 'Provision a node (returns API key)', 'admin/operator'],
    ['GET', '/api/devices/:id', 'Node detail + 120 readings + alerts', 'auth'],
    ['PATCH', '/api/devices/:id', 'Update node metadata / status', 'admin/operator'],
    ['DELETE', '/api/devices/:id', 'Remove node and its telemetry', 'admin'],
    ['POST', '/api/readings', 'Ingest a sample — X-API-Key or session', 'device'],
    ['GET', '/api/readings', 'Filter by device_id, status, limit', 'auth'],
    ['GET', '/api/valves', 'All valves with node + zone', 'auth'],
    ['PATCH', '/api/valves/:id', 'Open/close, toggle auto mode', 'admin/operator'],
    ['GET', '/api/alerts', 'Filter by status and severity', 'auth'],
    ['PATCH', '/api/alerts/:id', 'Acknowledge / resolve / reopen', 'admin/operator'],
    ['GET', '/api/orders', 'Residents see only their own orders', 'auth'],
    ['POST', '/api/orders', 'Create a water request', 'auth'],
    ['PATCH', '/api/orders/:id', 'Update status or details', 'auth'],
    ['GET', '/api/users', 'List accounts', 'admin'],
    ['GET/PATCH', '/api/settings', 'Thresholds, site profile, simulator', 'admin'],
    ['GET', '/api/audit', 'Last 100 write operations', 'admin/operator']
  ];

  async function render() {
    const wrap = h('div', { class: 'stack' });
    const key = A.App.user.role === 'resident' ? null : await firstKey();

    wrap.appendChild(A.pageHeader({
      title: 'API & documentation',
      subtitle: 'The same JSON API powers the dashboard, the ESP32 nodes and any external reporting tool.'
    }));

    wrap.appendChild(h('div', { class: 'card' }, h('div', { class: 'card-body docs' },
      h('h3', null, 'Authentication'),
      h('p', null, 'Humans sign in with email + password and receive an httpOnly session cookie. Machines (ESP32 nodes) send the per-device API key issued at provisioning in the ',
        h('code', null, 'X-API-Key'), ' header.'),
      h('h3', null, 'Ingest a sample'),
      h('pre', { class: 'code-block' },
        h('span', { class: 'c-com' }, '# from the ESP32 (or curl)'), '\n',
        h('span', { class: 'c-key' }, 'curl'), ' -X POST ' + location.origin + '/api/readings \\\n',
        '  -H ', h('span', { class: 'c-str' }, '"X-API-Key: ' + (key || 'YOUR_DEVICE_KEY') + '"'), ' \\\n',
        '  -H ', h('span', { class: 'c-str' }, '"Content-Type: application/json"'), ' \\\n',
        '  -d ', h('span', { class: 'c-str' }, `'{"turbidity_ntu": 3.2, "tds_ppm": 412, "ph": 7.28, "temperature_c": 22.4}'`)),
      h('p', { class: 'small muted' }, 'Response includes the graded status, the lamp the node should drive, and whether a valve was auto-closed:'),
      h('pre', { class: 'code-block' }, `{
  "ok": true,
  "reading": { "id": 914, "turbidity_ntu": 3.2, "tds_ppm": 412, "ph": 7.28, "status": "green" },
  "analysis": { "status": "green", "bands": { "turbidity": "green", "tds": "green", "ph": "green" }, "issues": [] },
  "valves": [{ "id": 5, "state": "open", "mode": "auto" }],
  "auto_shutoff": [],
  "lamp": { "green": true, "amber": false, "red": false }
}`),
      h('h3', null, 'Endpoint reference'),
      h('table', null,
        h('thead', null, h('tr', null, h('th', null, 'Method'), h('th', null, 'Path'), h('th', null, 'Purpose'), h('th', null, 'Access'))),
        h('tbody', null, ENDPOINTS.map(([m, p, desc, access]) => h('tr', null,
          h('td', null, h('span', { class: `pill ${m === 'POST' ? 'green' : m.startsWith('DELETE') ? 'red' : m === 'GET' ? 'blue' : 'amber'}` }, m)),
          h('td', null, h('code', null, p)),
          h('td', null, h('span', { class: 'small' }, desc)),
          h('td', null, h('span', { class: 'pill grey' }, access))
        )))
      ),
      h('h3', null, 'Data model'),
      h('ul', null,
        h('li', null, h('code', null, 'zones'), ' → estate clusters (Central, Shieywe Ridge, Kefinco Flats, Bukhungu End, Mahiakalo Lane).'),
        h('li', null, h('code', null, 'devices'), ' → ESP32 nodes; each has an API key, firmware version and zone.'),
        h('li', null, h('code', null, 'readings'), ' → immutable samples (turbidity, TDS, pH, temperature, graded status, source).'),
        h('li', null, h('code', null, 'valves'), ' → PVC isolation valves attached to a node, with auto/manual mode and shutoff flag.'),
        h('li', null, h('code', null, 'alerts'), ' → rule-generated or manual, with acknowledge / resolve lifecycle.'),
        h('li', null, h('code', null, 'orders'), ' → resident water requests and their fulfilment status.'),
        h('li', null, h('code', null, 'audit_log'), ' → every write, attributed to a user.')
      ),
      h('h3', null, 'Roles'),
      h('table', null,
        h('thead', null, h('tr', null, h('th', null, 'Role'), h('th', null, 'Can do'))),
        h('tbody', null,
          h('tr', null, h('td', null, 'admin'), h('td', null, 'Everything, including people management, thresholds and deletions.')),
          h('tr', null, h('td', null, 'operator'), h('td', null, 'Monitor, acknowledge/resolve alerts, operate valves, manage nodes/zones, run the order queue.')),
          h('tr', null, h('td', null, 'resident'), h('td', null, 'Read estate + zone status, view their zone’s readings, create and track their own water orders.')))
      ),
      h('h3', null, 'Accounts'),
      h('p', { class: 'small faint' }, 'Accounts are created by an administrator under Users. Passwords are stored as salted scrypt hashes and sessions expire after 7 days.'),
      h('p', { class: 'small faint' }, 'Storage: Supabase Postgres with row-level security enabled on every table; the server connects with its own database role. The demo simulator, when switched on in Settings, adds a sample per online node whenever the dashboard is open.')
    )));

    return wrap;
  }

  async function firstKey() {
    try {
      const d = await A.api('/devices');
      const withKey = d.devices.find((x) => x.api_key);
      if (withKey) return withKey.api_key;
      const one = await A.api(`/devices/${d.devices[0].id}`);
      return one.device.api_key;
    } catch { return null; }
  }

  A.App.pages.docs = { title: 'API & docs', crumb: 'Hardware', render };
})();
