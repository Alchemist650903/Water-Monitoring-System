/* ============================================================
   Page: Sensor nodes — CRUD for the ESP32 fleet + detail drawer
   ============================================================ */
'use strict';
(function () {
  const A = window.Aqua;
  const { h, icon, relTime, statusLamp, statusPill, emptyState, fmtDate, fmtTime } = A;

  let host, rows = [], zones = [], search = '', zoneFilter = '', statusFilter = '';
  let listEl = null, countEl = null;

  const canEdit = () => ['admin', 'operator'].includes(A.App.user.role);
  const canDelete = () => A.App.user.role === 'admin';

  async function render() {
    const wrap = h('div', { class: 'stack' });
    host = wrap;
    const [dev, z] = await Promise.all([A.api('/devices'), A.api('/zones')]);
    rows = dev.devices;
    zones = z.zones;

    wrap.appendChild(A.pageHeader({
      title: 'Sensor nodes',
      subtitle: 'ESP32 chambers with turbidity, TDS and pH probes. Each node drives a red/amber/green lamp and its isolation valve.',
      actions: canEdit() ? [h('button', { class: 'btn', onclick: () => editModal(null) }, icon('plus'), 'Provision node')] : null
    }));
    wrap.appendChild(toolbar());
    countEl = wrap.querySelector('#count');
    listEl = listHost();
    wrap.appendChild(listEl);
    paint();
    return wrap;
  }

  function toolbar() {
    return h('div', { class: 'card' }, h('div', { class: 'card-body', style: { display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'flex-end' } },
      h('div', { class: 'field', style: { marginBottom: 0, flex: '1 1 230px' } },
        h('label', null, 'Search'),
        h('input', {
          class: 'input', placeholder: 'Name, code or location…', value: search,
          oninput: (e) => { search = e.target.value; paint(); }
        })
      ),
      h('div', { class: 'field', style: { marginBottom: 0, minWidth: '168px' } },
        h('label', null, 'Zone'),
        h('select', { class: 'select', onchange: (e) => { zoneFilter = e.target.value; paint(); } },
          h('option', { value: '' }, 'All zones'),
          zones.map((z) => h('option', { value: String(z.id), selected: zoneFilter === String(z.id) }, z.name))
        )
      ),
      h('div', { class: 'field', style: { marginBottom: 0, minWidth: '150px' } },
        h('label', null, 'Status'),
        h('select', { class: 'select', onchange: (e) => { statusFilter = e.target.value; paint(); } },
          h('option', { value: '' }, 'Any status'),
          ['online', 'maintenance', 'offline'].map((s) => h('option', { value: s, selected: statusFilter === s }, A.cap(s)))
        )
      ),
      h('div', { class: 'grow' }),
      h('span', { class: 'small muted', id: 'count' }, '')
    ));
  }

  function listHost() {
    const el = h('div', { class: 'card', id: 'list' });
    return el;
  }

  const zoneName = (id) => {
    const z = zones.find((x) => x.id === id);
    return z ? z.name : 'Unassigned';
  };

  function filtered() {
    const q = search.trim().toLowerCase();
    return rows.filter((d) => {
      if (zoneFilter && String(d.zone_id) !== zoneFilter) return false;
      if (statusFilter && d.status !== statusFilter) return false;
      if (!q) return true;
      return `${d.name} ${d.code} ${d.location || ''} ${zoneName(d.zone_id)}`.toLowerCase().includes(q);
    });
  }

  function paint() {
    const list = listEl;
    if (!list) return;
    const data = filtered();
    if (countEl) countEl.textContent = `${data.length} of ${rows.length} nodes`;
    A.clear(list);

    if (!rows.length) {
      list.appendChild(emptyState({
        iconName: 'cpu', title: 'No sensor nodes provisioned',
        message: 'Add your first ESP32 node — you will get an API key to flash into the firmware.',
        action: canEdit() ? h('button', { class: 'btn btn-sm', onclick: () => editModal(null) }, 'Provision node') : null
      }));
      return;
    }
    if (!data.length) {
      list.appendChild(emptyState({
        iconName: 'search', title: 'No nodes match',
        message: 'Try clearing the search box or switching the zone filter.',
        action: h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { search = ''; zoneFilter = ''; statusFilter = ''; const t = document.querySelector('.toolbar-reset'); A.router(); } }, 'Reset filters')
      }));
      return;
    }

    list.appendChild(h('div', { class: 'card-body' },
      h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(318px, 1fr))', gap: '13px' } },
        data.map(card)
      )
    ));
  }

  function card(d) {
    const r = d.reading;
    const t = A.App.thresholds || {};
    const band = (param, v) => {
      if (!t.turbidity || v == null) return '';
      if (param === 'turbidity') return v <= t.turbidity.green_max ? 'b-green' : v <= t.turbidity.amber_max ? 'b-amber' : 'b-red';
      if (param === 'tds') return v <= t.tds.green_max ? 'b-green' : v <= t.tds.amber_max ? 'b-amber' : 'b-red';
      return (v >= t.ph.green_min && v <= t.ph.green_max) ? 'b-green' : (v >= t.ph.amber_min && v <= t.ph.amber_max) ? 'b-amber' : 'b-red';
    };
    const closed = d.valves.filter((v) => v.state === 'closed').length;

    return h('div', { class: 'device-card', style: { border: '1px solid var(--line-2)', borderRadius: '12px', background: '#fff' } },
      h('div', { class: 'dc-head' },
        A.trafficLight(d.status === 'offline' ? null : r ? r.status : null),
        h('div', { class: 'grow', style: { minWidth: 0 } },
          h('div', { style: { fontWeight: '620', fontSize: '.93rem' } }, d.name),
          h('div', { class: 'tiny faint truncate' }, `${d.code} · ${zoneName(d.zone_id)}`)
        ),
        statusPill(d.status)
      ),
      h('div', { class: 'small muted truncate' }, d.location || 'No location recorded'),
      h('div', { class: 'dc-reading' },
        h('div', { class: `metric ${r ? band('turbidity', r.turbidity_ntu) : ''}` },
          h('div', { class: 'm-label' }, 'Turbidity'),
          h('div', { class: 'm-value' }, r ? r.turbidity_ntu : '—', h('small', null, 'NTU'))),
        h('div', { class: `metric ${r ? band('tds', r.tds_ppm) : ''}` },
          h('div', { class: 'm-label' }, 'TDS'),
          h('div', { class: 'm-value' }, r ? Math.round(r.tds_ppm) : '—', h('small', null, 'ppm'))),
        h('div', { class: `metric ${r ? band('ph', r.ph) : ''}` },
          h('div', { class: 'm-label' }, 'pH'),
          h('div', { class: 'm-value' }, r ? r.ph.toFixed(2) : '—'))
      ),
      h('div', { class: 'row row-wrap', style: { gap: '6px' } },
        h('span', { class: 'pill grey' }, r ? `seen ${relTime(r.recorded_at)}` : 'never reported'),
        h('span', { class: `pill ${closed ? 'red' : d.valves.length ? 'green' : 'grey'}` },
          d.valves.length ? `${closed ? 'Valve closed' : 'Valve open'}${d.valves.length > 1 ? ` ×${d.valves.length}` : ''}` : 'No valve'),
        h('span', { class: 'pill grey mono' }, `fw ${d.firmware || '—'}`)
      ),
      h('div', { class: 'row', style: { gap: '6px', borderTop: '1px solid var(--line-2)', paddingTop: '10px' } },
        h('button', { class: 'btn btn-ghost btn-sm grow', onclick: () => detail(d.id) }, icon('activity'), 'Inspect'),
        canEdit() ? h('button', { class: 'btn btn-quiet btn-icon', title: 'Edit', onclick: () => editModal(d) }, icon('edit')) : null,
        canDelete() ? h('button', { class: 'btn btn-quiet btn-icon', title: 'Delete', style: { color: 'var(--red)' }, onclick: () => remove(d) }, icon('trash')) : null
      )
    );
  }

  function nodeForm(d) {
    const name = h('input', { class: 'input', value: d ? d.name : '', required: true, placeholder: 'e.g. Mahiakalo Outlet Node' });
    const code = h('input', { class: 'input', value: d ? d.code : '', required: true, placeholder: 'LRB-N09', style: { textTransform: 'uppercase' } });
    const zone = h('select', { class: 'select' }, h('option', { value: '' }, 'Unassigned'),
      zones.map((z) => h('option', { value: String(z.id), selected: d && d.zone_id === z.id }, `${z.name} (${z.code})`)));
    const location = h('input', { class: 'input', value: d ? d.location || '' : '', placeholder: 'Riser cupboard, Block B' });
    const ip = h('input', { class: 'input', value: d ? d.ip_address || '' : '', placeholder: '10.24.6.19' });
    const firmware = h('input', { class: 'input', value: d ? d.firmware || '' : '1.4.2' });
    const status = h('select', { class: 'select' }, ['online', 'maintenance', 'offline'].map((s) =>
      h('option', { value: s, selected: (d ? d.status : 'online') === s }, A.cap(s))));
    const notes = h('textarea', { class: 'textarea', placeholder: 'Calibration notes, probe serials…' }, d ? d.notes || '' : '');
    return { name, code, zone, location, ip, firmware, status, notes };
  }

  function editModal(d) {
    const f = nodeForm(d);
    A.openModal({
      title: d ? 'Edit sensor node' : 'Provision a sensor node',
      subtitle: d ? `${d.code} · ${zoneName(d.zone_id)}` : 'A fresh API key is generated for the ESP32 firmware.',
      submitLabel: d ? 'Save changes' : 'Provision node',
      body: () => frag(
        h('div', { class: 'grid-2' },
          h('div', { class: 'field' }, h('label', null, 'Node name'), f.name),
          h('div', { class: 'field' }, h('label', null, 'Node code'), f.code)
        ),
        h('div', { class: 'grid-2' },
          h('div', { class: 'field' }, h('label', null, 'Zone'), f.zone),
          h('div', { class: 'field' }, h('label', null, 'Status'), f.status)
        ),
        h('div', { class: 'field' }, h('label', null, 'Location'), f.location),
        h('div', { class: 'grid-2' },
          h('div', { class: 'field' }, h('label', null, 'Static IP'), f.ip),
          h('div', { class: 'field' }, h('label', null, 'Firmware'), f.firmware)
        ),
        h('div', { class: 'field' }, h('label', null, 'Notes'), f.notes)
      ),
      onSubmit: async () => {
        const body = {
          name: f.name.value.trim(), code: f.code.value.trim(), zone_id: f.zone.value || null,
          location: f.location.value || null, ip_address: f.ip.value || null,
          firmware: f.firmware.value || null, status: f.status.value, notes: f.notes.value || null
        };
        if (d) {
          const res = await A.api(`/devices/${d.id}`, { method: 'PATCH', body });
          const idx = rows.findIndex((r) => r.id === d.id);
          rows[idx] = { ...rows[idx], ...res.device };
          A.toast('Node updated', 'ok');
        } else {
          const res = await A.api('/devices', { method: 'POST', body });
          rows.push({ ...res.device, valves: [], reading: null });
          A.toast('Node provisioned — copy the API key into the firmware', 'ok');
          paint();
          showKey(res.device);
          return true;
        }
        paint();
        return true;
      }
    });
  }

  // Called AFTER the provision modal has closed, so the credential sheet stacks on top.
  async function showKey(device) {
    const res = await A.api(`/devices/${device.id}`);
    const key = res.device.api_key;
    {
      A.openModal({
        title: 'Firmware credentials',
        subtitle: `${device.code} is now listening for samples.`,
        hideFooter: false,
        submitLabel: 'Done',
        onSubmit: async () => true,
        body: () => frag(
          h('p', { class: 'small muted', style: { marginBottom: '12px' } },
            'Paste this key into the ESP32 sketch (or the splash screen config). It is the only credential the node needs.'),
          h('div', { class: 'code-block' }, h('span', { class: 'c-com' }, '// AquaSentinel firmware config'), '\n',
            h('span', { class: 'c-key' }, 'const char* DEVICE_CODE'), ' = ', h('span', { class: 'c-str' }, `"${device.code}"`), ';\n',
            h('span', { class: 'c-key' }, 'const char* API_KEY'), '     = ', h('span', { class: 'c-str' }, `"${key}"`), ';'),
          h('button', {
            class: 'btn btn-ghost btn-sm', type: 'button', style: { marginTop: '12px' },
            onclick: async () => {
              try { await navigator.clipboard.writeText(key); A.toast('API key copied', 'ok'); }
              catch { A.toast('Copy failed — select the key manually', 'err'); }
            }
          }, icon('key'), 'Copy API key')
        )
      });
    }
  }

  async function remove(d) {
    const ok = await A.confirmDialog({
      title: 'Delete sensor node?',
      message: `${d.name} (${d.code}) will be removed along with its readings, valves and alert history. This cannot be undone.`,
      confirmLabel: 'Delete node'
    });
    if (!ok) return;
    const before = rows.slice();
    rows = rows.filter((r) => r.id !== d.id);
    paint();
    try {
      await A.api(`/devices/${d.id}`, { method: 'DELETE' });
      A.toast('Node deleted', 'ok');
    } catch {
      rows = before;
      paint();
    }
  }

  async function detail(id) {
    const loading = A.openModal({
      title: 'Loading node…', hideFooter: true, size: 'wide',
      body: () => h('div', { class: 'loading-block' }, h('span', { class: 'spinner dark lg' }), 'Fetching telemetry…')
    });
    let data;
    try {
      data = await A.api(`/devices/${id}`);
    } catch (e) {
      return;
    }
    A.closeModal(null);
    const d = data.device;
    const readings = data.readings.slice().reverse();
    const t = A.App.thresholds;

    A.openModal({
      title: d.name,
      subtitle: `${d.code} · ${d.zone_name || zoneName(d.zone_id)} · ${d.location || 'no location'}`,
      size: 'wide', hideFooter: true,
      body: () => frag(
        h('div', { class: 'row row-wrap', style: { gap: '10px', marginBottom: '14px' } },
          A.trafficLight(d.status === 'offline' ? null : (d.readings ? d.readings[0].status : null)),
          statusPill(d.status),
          h('span', { class: 'pill grey' }, `fw ${d.firmware || '—'}`),
          h('span', { class: 'pill grey mono' }, d.ip_address || 'no IP'),
          h('span', { class: 'pill grey' }, `last seen ${relTime(d.last_seen)}`)
        ),
        h('div', { class: 'chart-box', style: { marginBottom: '16px' } },
          window.Charts.lineChart({
            points: readings.map((r) => ({ t: r.recorded_at, value: r.turbidity_ntu, status: r.status })),
            bands: [
              { from: 0, to: t.turbidity.green_max, color: '#e4f6ec', opacity: 0.9 },
              { from: t.turbidity.green_max, to: t.turbidity.amber_max, color: '#fdf1dc', opacity: 0.9 },
              { from: t.turbidity.amber_max, to: Math.max(t.turbidity.amber_max + 2, ...readings.map((r) => r.turbidity_ntu)), color: '#fdeaea', opacity: 0.9 }
            ],
            color: '#0d7f8c', height: 150, valueFormat: (v) => Math.round(v), unit: 'NTU'
          })
        ),
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: '12px' } },
          h('div', null, h('h3', { style: { marginBottom: '7px' } }, 'Identity'),
            h('dl', { class: 'kv' },
              h('dt', null, 'Installed'), h('dd', null, fmtDate(d.installed_at)),
              h('dt', null, 'Zone'), h('dd', null, d.zone_name || '—'),
              h('dt', null, 'Notes'), h('dd', null, d.notes || '—')
            )),
          h('div', null, h('h3', { style: { marginBottom: '7px' } }, 'Valves'),
            d.valves.length ? d.valves.map((v) => h('div', { class: 'row', style: { gap: '7px', marginBottom: '6px' } },
              h('span', { class: `pill ${v.state === 'closed' ? 'red' : 'green'}` }, v.state),
              h('span', { class: 'small truncate' }, v.name),
              h('span', { class: 'pill grey' }, v.mode)
            )) : h('p', { class: 'small faint' }, 'No valves attached.'))
        ),
        h('h3', { style: { margin: '16px 0 7px' } }, 'Recent samples'),
        h('div', { class: 'table-wrap', style: { border: '1px solid var(--line-2)', borderRadius: '9px' } },
          h('table', { class: 'data' },
            h('thead', null, h('tr', null, h('th', null, 'Time'), h('th', null, 'Turbidity'), h('th', null, 'TDS'), h('th', null, 'pH'), h('th', null, 'Light'))),
            h('tbody', null, readings.slice(-10).reverse().map((r) => h('tr', null,
              h('td', null, h('span', { class: 'small' }, fmtTime(r.recorded_at, true))),
              h('td', null, h('span', { class: 'mono' }, `${r.turbidity_ntu} NTU`)),
              h('td', null, h('span', { class: 'mono' }, `${Math.round(r.tds_ppm)} ppm`)),
              h('td', null, h('span', { class: 'mono' }, r.ph.toFixed(2))),
              h('td', null, statusLamp(r.status))
            )))
          )
        )
      )
    });
  }

  A.App.pages.devices = { title: 'Sensor nodes', crumb: 'Monitoring', render };
})();
