/* ============================================================
   Page: Live readings — stream of samples + manual / device ingest
   ============================================================ */
'use strict';
(function () {
  const A = window.Aqua;
  const { h, icon, relTime, fmtTime, statusLamp, statusPill, emptyState } = A;

  let host, feedHost, chartHost, subEl, devices = [], settings, filters = { device_id: '', status: '' }, lastSeenId = 0, liveOn = true;

  async function load(opts = {}) {
    const [dev, cfg] = await Promise.all([A.api('/devices'), A.api('/settings')]);
    devices = dev.devices;
    settings = cfg;
    if (opts.initial) {
      const defaultDevice = devices.find((d) => d.status === 'online') || devices[0];
      filters.device_id = defaultDevice ? String(defaultDevice.id) : '';
    }
  }

  async function render() {
    const wrap = h('div', { class: 'stack' });
    host = wrap;
    await load({ initial: true });
    if (!devices.length) {
      wrap.appendChild(h('div', { class: 'card' }, emptyState({
        iconName: 'cpu', title: 'No sensor nodes yet',
        message: 'Provision an ESP32 node to start streaming turbidity, TDS and pH samples.',
        action: A.App.user.role === 'resident' ? null : h('a', { class: 'btn btn-sm', href: '#/devices' }, 'Add a node')
      })));
      return wrap;
    }

    const addBtn = A.App.user.role === 'resident' ? null
      : h('button', { class: 'btn', onclick: manualReadingModal }, icon('plus'), 'Log a field sample');
    const simBtn = A.App.user.role === 'resident' ? null
      : h('button', { class: 'btn btn-ghost', onclick: simulate }, icon('refresh'), 'Simulate reading');

    wrap.append(
      A.pageHeader({
        title: 'Live readings',
        subtitle: 'Every sample is graded against the WHO bands and drives the tri-colour lamp at the chamber.',
        actions: [simBtn, addBtn]
      }),
      toolbar(),
      h('div', { class: 'row row-wrap', style: { alignItems: 'stretch', gap: '16px' } },
        h('div', { class: 'card grow', style: { flex: '2 1 520px', minWidth: '320px' } }, chartCard()),
        h('div', { class: 'card', style: { flex: '1 1 300px', minWidth: '280px' } }, thresholdsCard())
      ),
      h('div', { class: 'card' },
        h('div', { class: 'card-head' },
          h('div', null,
            h('h2', null, 'Sample stream'),
            h('p', { class: 'small muted', id: 'feed-sub' }, 'Auto-refreshing every 10 seconds')
          ),
          h('div', { class: 'row' },
            h('label', { class: 'check' },
              h('input', { type: 'checkbox', checked: liveOn, onchange: (e) => { liveOn = e.target.checked; schedule(); } }),
              'Live'
            )
          )
        ),
        h('div', { id: 'feed' }, A.skeletonTable(6, 5))
      )
    );

    feedHost = wrap.querySelector('#feed');
    chartHost = wrap.querySelector('#chart');
    subEl = wrap.querySelector('#feed-sub');
    await refreshFeed(true);
    schedule();
    return wrap;
  }

  let timer = null;
  function schedule() {
    if (timer) clearInterval(timer);
    if (subEl) subEl.textContent = liveOn ? 'Auto-refreshing every 10 seconds' : 'Live updates paused';
    if (!liveOn) return;
    timer = setInterval(async () => {
      if (!document.body.contains(host)) { clearInterval(timer); return; }
      try { await refreshFeed(false); } catch { /* ignore */ }
    }, 10000);
  }

  function toolbar() {
    return h('div', { class: 'card' },
      h('div', { class: 'card-body', style: { display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'flex-end' } },
        h('div', { class: 'field', style: { marginBottom: 0, minWidth: '230px' } },
          h('label', null, 'Sensor node'),
          h('select', {
            class: 'select', onchange: async (e) => { filters.device_id = e.target.value; await refreshFeed(true); }
          },
            h('option', { value: '' }, 'All nodes'),
            devices.map((d) => h('option', { value: String(d.id), selected: String(d.id) === filters.device_id }, `${d.name} · ${d.code}`))
          )
        ),
        h('div', { class: 'field', style: { marginBottom: 0, minWidth: '150px' } },
          h('label', null, 'Light'),
          h('select', {
            class: 'select', onchange: async (e) => { filters.status = e.target.value; await refreshFeed(true); }
          },
            h('option', { value: '' }, 'Any'),
            h('option', { value: 'green' }, 'Green — safe'),
            h('option', { value: 'amber' }, 'Amber — caution'),
            h('option', { value: 'red' }, 'Red — unsafe')
          )
        ),
        h('div', { class: 'grow' }),
        h('button', { class: 'btn btn-ghost btn-sm', onclick: () => refreshFeed(true) }, icon('refresh'), 'Refresh now')
      )
    );
  }

  const METRICS = [
    { key: 'turbidity_ntu', label: 'Turbidity', unit: 'NTU', color: '#0d7f8c' },
    { key: 'tds_ppm', label: 'TDS', unit: 'ppm', color: '#4f6bd8' },
    { key: 'ph', label: 'pH', unit: 'pH', color: '#17915b' }
  ];
  let activeMetric = 0;

  function chartCard() {
    return frag(
      h('div', { class: 'card-head' },
        h('div', null, h('h2', null, 'Parameter trace'), h('p', { class: 'small muted' }, 'Last 60 samples for the selected node')),
        h('div', { class: 'seg' },
          METRICS.map((m, i) => h('button', {
            class: activeMetric === i ? 'active' : '',
            onclick: (e) => {
              activeMetric = i;
              [...e.target.parentNode.children].forEach((b) => b.classList.remove('active'));
              e.target.classList.add('active');
              refreshChart();
            }
          }, m.label))
        )
      ),
      h('div', { class: 'card-body' }, h('div', { id: 'chart' }, h('div', { class: 'skeleton', style: { height: '170px' } })))
    );
  }

  function thresholdsCard() {
    const t = settings.thresholds;
    const rows = [
      { label: 'Turbidity', safe: `< ${t.turbidity.green_max}`, caution: `${t.turbidity.green_max}–${t.turbidity.amber_max}`, unsafe: `> ${t.turbidity.amber_max}`, unit: 'NTU' },
      { label: 'TDS', safe: `< ${t.tds.green_max}`, caution: `${t.tds.green_max}–${t.tds.amber_max}`, unsafe: `> ${t.tds.amber_max}`, unit: 'ppm' },
      { label: 'pH', safe: `${t.ph.green_min}–${t.ph.green_max}`, caution: `${t.ph.amber_min}–${t.ph.amber_min + 0.5} / ${t.ph.green_max}–${t.ph.amber_max}`, unsafe: 'outside', unit: 'pH' }
    ];
    return frag(
      h('div', { class: 'card-head' }, h('div', null, h('h2', null, 'Grading bands'),
        h('p', { class: 'small muted' }, 'WHO GDWQ drinking-water limits'))),
      h('div', { class: 'card-body stack-sm' },
        rows.map((r) => h('div', null,
          h('div', { class: 'spread', style: { marginBottom: '4px' } },
            h('b', { class: 'small' }, r.label),
            h('span', { class: 'tiny faint mono' }, r.unit)
          ),
          h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '5px' } },
            h('div', { class: 'metric b-green' }, h('div', { class: 'm-label' }, 'Safe'), h('div', { style: { fontSize: '.82rem', fontWeight: '600' } }, r.safe)),
            h('div', { class: 'metric b-amber' }, h('div', { class: 'm-label' }, 'Caution'), h('div', { style: { fontSize: '.82rem', fontWeight: '600' } }, r.caution)),
            h('div', { class: 'metric b-red' }, h('div', { class: 'm-label' }, 'Unsafe'), h('div', { style: { fontSize: '.82rem', fontWeight: '600' } }, r.unsafe))
          )
        )),
        h('p', { class: 'tiny faint', style: { marginTop: '6px' } }, 'Thresholds are editable by administrators under Thresholds.')
      )
    );
  }

  function currentRows() { return (window.__readings || []); }

  async function refreshFeed(showSkeleton) {
    const qs = new URLSearchParams();
    if (filters.device_id) qs.set('device_id', filters.device_id);
    if (filters.status) qs.set('status', filters.status);
    qs.set('limit', '60');
    if (showSkeleton && feedHost) { A.clear(feedHost); feedHost.appendChild(A.skeletonTable(6, 5)); }
    const data = await A.api('/readings?' + qs.toString());
    window.__readings = data.readings;
    paintFeed(showSkeleton);
    refreshChart();
  }

  function paintFeed(initial) {
    if (!feedHost) return;
    const rows = currentRows();
    const t = settings.thresholds;
    A.clear(feedHost);
    if (!rows.length) {
      feedHost.appendChild(emptyState({
        iconName: 'activity', title: 'No samples match these filters',
        message: 'Widen the node or light filter, or log a field sample to get started.',
        action: A.App.user.role === 'resident' ? null : h('button', { class: 'btn btn-sm', onclick: manualReadingModal }, 'Log a field sample')
      }));
      return;
    }
    const newest = rows[0];
    const fresh = !initial && newest && newest.id !== lastSeenId;
    if (newest) lastSeenId = newest.id;

    feedHost.appendChild(h('div', { class: 'table-wrap' },
      h('table', { class: 'data' },
        h('thead', null, h('tr', null,
          h('th', null, 'Time'), h('th', null, 'Node'), h('th', null, 'Turbidity (NTU)'),
          h('th', null, 'TDS (ppm)'), h('th', null, 'pH'), h('th', { class: 'hide-sm' }, 'Temp'), h('th', null, 'Light'), h('th', { class: 'hide-sm' }, 'Source')
        )),
        h('tbody', null, rows.map((r, i) => {
          const turbBand = r.turbidity_ntu <= t.turbidity.green_max ? 'green' : r.turbidity_ntu <= t.turbidity.amber_max ? 'amber' : 'red';
          const tdsBand = r.tds_ppm <= t.tds.green_max ? 'green' : r.tds_ppm <= t.tds.amber_max ? 'amber' : 'red';
          const phBand = (r.ph >= t.ph.green_min && r.ph <= t.ph.green_max) ? 'green' : (r.ph >= t.ph.amber_min && r.ph <= t.ph.amber_max) ? 'amber' : 'red';
          return h('tr', { class: fresh && i === 0 ? 'is-fresh' : '' },
            h('td', null, h('span', { class: 'small' }, fmtTime(r.recorded_at, true)), h('div', { class: 'tiny faint' }, relTime(r.recorded_at))),
            h('td', null, h('div', { style: { fontWeight: '550' } }, r.device_name), h('div', { class: 'tiny faint' }, r.device_code)),
            h('td', null, h('span', { class: `pill ${turbBand === 'green' ? 'grey' : turbBand}` }, String(r.turbidity_ntu))),
            h('td', null, h('span', { class: `pill ${tdsBand === 'green' ? 'grey' : tdsBand}` }, String(Math.round(r.tds_ppm)))),
            h('td', null, h('span', { class: `pill ${phBand === 'green' ? 'grey' : phBand}` }, r.ph.toFixed(2))),
            h('td', { class: 'hide-sm' }, h('span', { class: 'small muted' }, r.temperature_c != null ? `${r.temperature_c} °C` : '—')),
            h('td', null, statusLamp(r.status)),
            h('td', { class: 'hide-sm' }, statusPill(r.source)),
            );
        }))
      )
    ));
    if (!initial) {
      if (subEl) subEl.textContent = `Live · ${rows.length} samples · updated ${fmtTime(new Date().toISOString())}`;
    }
  }

  async function refreshChart() {
    if (!chartHost) return;
    const rows = currentRows().slice().reverse();
    const metric = METRICS[activeMetric];
    const t = settings.thresholds;
    let bands = [];
    if (metric.key === 'turbidity_ntu') {
      const maxV = Math.max(t.turbidity.amber_max + 2, ...rows.map((r) => r.turbidity_ntu));
      bands = [
        { from: 0, to: t.turbidity.green_max, color: '#e4f6ec', opacity: 0.9 },
        { from: t.turbidity.green_max, to: t.turbidity.amber_max, color: '#fdf1dc', opacity: 0.9 },
        { from: t.turbidity.amber_max, to: maxV, color: '#fdeaea', opacity: 0.9 }
      ];
    } else if (metric.key === 'tds_ppm') {
      const maxV = Math.max(t.tds.amber_max + 100, ...rows.map((r) => r.tds_ppm));
      bands = [
        { from: 0, to: t.tds.green_max, color: '#e4f6ec', opacity: 0.9 },
        { from: t.tds.green_max, to: t.tds.amber_max, color: '#fdf1dc', opacity: 0.9 },
        { from: t.tds.amber_max, to: maxV, color: '#fdeaea', opacity: 0.9 }
      ];
    } else {
      bands = [
        { from: t.ph.amber_min, to: t.ph.green_min, color: '#fdf1dc', opacity: 0.9 },
        { from: t.ph.green_min, to: t.ph.green_max, color: '#e4f6ec', opacity: 0.9 },
        { from: t.ph.green_max, to: t.ph.amber_max, color: '#fdf1dc', opacity: 0.9 }
      ];
    }
    const chart = window.Charts.lineChart({
      points: rows.map((r) => ({ t: r.recorded_at, value: r[metric.key], status: r.status })),
      bands, color: metric.color, height: 176,
      valueFormat: (v) => (metric.key === 'ph' ? v.toFixed(1) : Math.round(v))
    });
    A.clear(chartHost);
    chartHost.appendChild(chart);
  }

  function manualReadingModal() {
    const sel = h('select', { class: 'select', name: 'device_id', required: true },
      devices.map((d) => h('option', { value: String(d.id), selected: filters.device_id === String(d.id) }, `${d.name} · ${d.code}`)));
    const turb = h('input', { class: 'input', type: 'number', step: '0.1', min: '0', name: 'turbidity', value: '2.4', required: true });
    const tds = h('input', { class: 'input', type: 'number', step: '1', min: '0', name: 'tds', value: '320', required: true });
    const ph = h('input', { class: 'input', type: 'number', step: '0.01', min: '0', max: '14', name: 'ph', value: '7.2', required: true });
    const temp = h('input', { class: 'input', type: 'number', step: '0.1', name: 'temp', value: '22.5' });
    const preview = h('div', { class: 'row', style: { gap: '8px', marginTop: '2px' } });

    const updatePreview = () => {
      const t = settings.thresholds;
      const statuses = [
        Number(turb.value) <= t.turbidity.green_max ? 'green' : Number(turb.value) <= t.turbidity.amber_max ? 'amber' : 'red',
        Number(tds.value) <= t.tds.green_max ? 'green' : Number(tds.value) <= t.tds.amber_max ? 'amber' : 'red',
        (Number(ph.value) >= t.ph.green_min && Number(ph.value) <= t.ph.green_max) ? 'green' : (Number(ph.value) >= t.ph.amber_min && Number(ph.value) <= t.ph.amber_max) ? 'amber' : 'red'
      ];
      const worst = statuses.includes('red') ? 'red' : statuses.includes('amber') ? 'amber' : 'green';
      A.clear(preview);
      preview.append(A.trafficLight(worst), statusLamp(worst), h('span', { class: 'tiny faint' }, 'device light preview'));
    };
    [turb, tds, ph].forEach((el) => el.addEventListener('input', updatePreview));
    setTimeout(updatePreview, 10);

    A.openModal({
      title: 'Log a field sample',
      subtitle: 'Use the handheld meter after a manual chamber test. The node light updates immediately.',
      submitLabel: 'Submit sample',
      body: (form) => frag(
        h('div', { class: 'field' }, h('label', null, 'Sensor node'), sel),
        h('div', { class: 'grid-2' },
          h('div', { class: 'field' }, h('label', null, 'Turbidity (NTU)'), turb),
          h('div', { class: 'field' }, h('label', null, 'TDS (ppm)'), tds),
          h('div', { class: 'field' }, h('label', null, 'pH'), ph),
          h('div', { class: 'field' }, h('label', null, 'Water temp (°C)'), temp)
        ),
        h('div', { class: 'field' }, h('label', null, 'Resulting light'), preview)
      ),
      onSubmit: async () => {
        const device = devices.find((d) => String(d.id) === sel.value);
        await A.api('/readings', {
          method: 'POST',
          body: {
            device_code: device.code, turbidity_ntu: Number(turb.value), tds_ppm: Number(tds.value),
            ph: Number(ph.value), temperature_c: temp.value === '' ? null : Number(temp.value)
          }
        });
        A.toast('Sample recorded — traffic light recalculated', 'ok');
        await refreshFeed(true);
        return true;
      }
    });
  }

  async function simulate() {
    await A.api('/simulate', { method: 'POST', body: { ticks: 1 } });
    A.toast('Simulated one device sweep', 'info', 2200);
    await refreshFeed(false);
  }

  A.App.pages.readings = { title: 'Live readings', crumb: 'Monitoring', render };
})();
