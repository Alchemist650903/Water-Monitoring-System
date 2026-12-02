/* ============================================================
   Page: Overview — estate wide water safety at a glance
   ============================================================ */
'use strict';
(function () {
  const A = window.Aqua;
  const { h, icon, fmtTime, relTime, statusLamp, statusPill, trafficLight, emptyState } = A;

  let trendMetric = 'turbidity';
  let data = null;
  let host = null;

  async function render() {
    const wrap = h('div', { class: 'stack' });
    const body = h('div', { class: 'stack' }, A.pageLoading('Reading the estate sensors…'));
    wrap.appendChild(body);
    host = body;

    data = await A.api('/dashboard');
    A.updateAlertBadge(data.stats.open_alerts);
    paint();

    // live poll every 20s — the simulator pushes new samples on its own cadence
    const timer = setInterval(async () => {
      if (!document.body.contains(wrap)) { clearInterval(timer); return; }
      try {
        const fresh = await A.api('/dashboard', { quiet: true });
        const changed = fresh.stats.readings_24h !== data.stats.readings_24h || fresh.stats.open_alerts !== data.stats.open_alerts;
        data = fresh;
        A.updateAlertBadge(fresh.stats.open_alerts);
        if (changed) paint();
      } catch { /* offline is fine */ }
    }, 20000);
    return wrap;
  }

  function paint() {
    if (!host) return;
    A.clear(host);
    host.append(
      heroBand(),
      spotlight(),
      kpiGrid(),
      h('div', { class: 'row row-wrap', style: { alignItems: 'stretch', gap: '16px' } },
        h('div', { class: 'card grow', style: { flex: '2 1 520px', minWidth: '320px' } }, trendCard()),
        h('div', { class: 'card', style: { flex: '1 1 320px', minWidth: '300px' } }, alertsCard())
      ),
      zonesSection(),
      nodesSection()
    );
  }

  function worstStatus() {
    const openAlerts = data.alerts || [];
    const openOnLiveNode = openAlerts.filter((a) => a.status !== 'resolved');
    if (data.counts.red || openOnLiveNode.some((a) => a.severity === 'critical' && a.parameter !== 'valve')) return 'red';
    if (data.counts.amber || openOnLiveNode.length) return 'amber';
    if (!data.stats.devices_online) return 'amber';
    return 'green';
  }

  function heroBand() {
    const status = worstStatus();
    const copy = {
      green: ['Water is safe across the estate', 'All reporting nodes are inside the WHO drinking-water limits. Valves remain open.'],
      amber: ['Caution — some nodes are outside the safe band', 'Residents in affected zones should boil water until the committee clears the alert.'],
      red: ['Unsafe water detected — valves have closed', 'One or more nodes breached the unsafe limit. Affected valves auto-closed where permitted.']
    }[status];

    return h('div', { class: `hero-status ${status}` },
      h('div', { class: 'hs-art' }, trafficLight(status, 'lg')),
      h('div', { style: { maxWidth: '520px' } },
        h('h2', null, copy[0]),
        h('p', null, copy[1])
      ),
      h('div', { class: 'hs-grid' },
        h('div', null, h('b', null, String(data.stats.devices_online)), 'nodes online'),
        h('div', null, h('b', null, String(data.stats.open_alerts)), 'open alerts'),
        h('div', null, h('b', null, `${data.stats.valves_closed}/${data.stats.valves_total}`), 'valves closed'),
        h('div', null, h('b', null, String(data.stats.households)), 'households')
      )
    );
  }

  /** Residents get a focused card for the zone their household belongs to. */
  function spotlight() {
    if (A.App.user.role !== 'resident' || !A.App.user.zone_id) return document.createComment('no-spotlight');
    const zone = data.zones.find((z) => z.id === A.App.user.zone_id);
    if (!zone) return document.createComment('no-zone');
    const nodes = data.devices.filter((d) => d.zone_id === zone.id && d.reading && d.status !== 'offline');
    const worst = nodes.some((d) => d.reading.status === 'red') ? 'red'
      : nodes.some((d) => d.reading.status === 'amber') ? 'amber' : nodes.length ? 'green' : null;
    const latest = nodes.map((d) => d.reading).sort((a, b) => b.recorded_at.localeCompare(a.recorded_at))[0];
    const guidance = {
      green: ['Safe to drink and use', 'Your zone is inside the WHO limits. No action needed.'],
      amber: ['Boil water before drinking', 'A parameter left the safe band in your zone. The committee has been notified.'],
      red: ['Do not drink — supply isolated', 'Valves in your zone closed automatically. Collect water from the estate kiosk until it clears.']
    }[worst] || ['No live data for your zone', 'The nodes in your zone have not reported recently.'];

    return h('div', { class: 'card' },
      h('div', { class: 'card-body', style: { display: 'flex', gap: '16px', alignItems: 'center', flexWrap: 'wrap' } },
        trafficLight(worst),
        h('div', { class: 'grow', style: { minWidth: '220px' } },
          h('div', { class: 'tiny', style: { textTransform: 'uppercase', letterSpacing: '.09em', color: 'var(--muted)', fontWeight: '640' } }, 'Your zone'),
          h('h2', { style: { marginTop: '2px' } }, zone.name),
          h('p', { class: 'small muted', style: { marginTop: '3px' } }, guidance[1])
        ),
        h('div', { class: 'row row-wrap', style: { gap: '8px' } },
          h('span', { class: 'pill grey' }, `${zone.household_count} households`),
          h('span', { class: 'pill grey' }, `${nodes.length} node${nodes.length === 1 ? '' : 's'}`),
          latest ? h('span', { class: 'pill grey' }, `turbidity ${latest.turbidity_ntu} NTU`) : null,
          latest ? h('span', { class: 'pill grey' }, `TDS ${Math.round(latest.tds_ppm)} ppm`) : null,
          latest ? h('span', { class: 'pill grey' }, `pH ${latest.ph.toFixed(2)}`) : null,
          h('span', { class: `pill ${worst === 'green' ? 'green' : worst === 'amber' ? 'amber' : worst === 'red' ? 'red' : 'grey'}` }, guidance[0])
        )
      )
    );
  }

  function kpi(label, value, meta, iconName, tone) {
    const tones = {
      green: ['var(--green-soft)', 'var(--green)'], amber: ['var(--amber-soft)', 'var(--amber)'],
      red: ['var(--red-soft)', 'var(--red)'], blue: ['var(--blue-soft)', 'var(--blue)'], brand: ['var(--brand-soft)', 'var(--brand)']
    }[tone || 'brand'];
    return h('div', { class: 'card kpi' },
      h('div', { class: 'kpi-ico', style: { background: tones[0], color: tones[1] } }, icon(iconName)),
      h('span', { class: 'kpi-label' }, label),
      h('span', { class: 'kpi-value' }, value),
      meta ? h('span', { class: 'kpi-meta' }, meta) : null
    );
  }

  function kpiGrid() {
    const s = data.stats;
    const lampCounts = [
      ['green', data.counts.green], ['amber', data.counts.amber], ['red', data.counts.red]
    ];
    return h('div', { class: 'kpi-grid' },
      kpi('Estate status',
        h('span', { class: 'row', style: { gap: '9px' } }, trafficLight(worstStatus()),
          h('span', null, { green: 'Safe', amber: 'Caution', red: 'Unsafe' }[worstStatus()])),
        h('span', { class: 'row', style: { gap: '5px' } }, ...lampCounts.map(([c, n]) =>
          h('span', { class: `pill ${c}`, title: `${n} node(s) showing ${c}` }, String(n)))),
        'waves', worstStatus() === 'green' ? 'green' : worstStatus()),
      kpi('Turbidity (24 h avg)', h('span', null, s.avg_turbidity != null ? s.avg_turbidity : '—', h('small', null, ' NTU')),
        `Limit ${data.thresholds.turbidity.green_max} NTU · WHO`, 'droplet',
        s.avg_turbidity == null ? 'brand' : s.avg_turbidity <= data.thresholds.turbidity.green_max ? 'green' : s.avg_turbidity <= data.thresholds.turbidity.amber_max ? 'amber' : 'red'),
      kpi('TDS (24 h avg)', h('span', null, s.avg_tds != null ? Math.round(s.avg_tds) : '—', h('small', null, ' ppm')),
        `Limit ${data.thresholds.tds.green_max} ppm`, 'gauge',
        s.avg_tds == null ? 'brand' : s.avg_tds <= data.thresholds.tds.green_max ? 'green' : s.avg_tds <= data.thresholds.tds.amber_max ? 'amber' : 'red'),
      kpi('pH (24 h avg)', h('span', null, s.avg_ph != null ? s.avg_ph : '—'),
        `Safe ${data.thresholds.ph.green_min} – ${data.thresholds.ph.green_max}`, 'activity',
        s.avg_ph == null ? 'brand' : (s.avg_ph >= data.thresholds.ph.green_min && s.avg_ph <= data.thresholds.ph.green_max) ? 'green' : 'amber'),
      kpi('Open alerts', h('span', null, s.open_alerts), s.critical_alerts ? `${s.critical_alerts} critical` : 'No critical alerts', 'bell', s.open_alerts ? 'amber' : 'green'),
      kpi('Order queue', h('span', null, s.open_orders), 'pending water requests', 'box', 'blue')
    );
  }

  const METRIC_META = {
    turbidity: { key: 'turbidity', label: 'Turbidity', unit: 'NTU', color: '#0d7f8c' },
    tds: { key: 'tds', label: 'TDS', unit: 'ppm', color: '#4f6bd8' },
    ph: { key: 'ph', label: 'pH', unit: 'pH', color: '#17915b' }
  };

  function trendCard() {
    const meta = METRIC_META[trendMetric];
    const t = data.thresholds;
    const points = data.trend.map((r) => ({ t: r.t, value: r[trendMetric], status: r.status }));
    let bands = [];
    if (trendMetric === 'turbidity') {
      bands = [
        { from: 0, to: t.turbidity.green_max, color: '#e4f6ec', opacity: 0.85 },
        { from: t.turbidity.green_max, to: t.turbidity.amber_max, color: '#fdf1dc', opacity: 0.9 },
        { from: t.turbidity.amber_max, to: Math.max(t.turbidity.amber_max + 1, ...points.map((p) => p.value || 0)), color: '#fdeaea', opacity: 0.85 }
      ];
    } else if (trendMetric === 'tds') {
      bands = [
        { from: 0, to: t.tds.green_max, color: '#e4f6ec', opacity: 0.85 },
        { from: t.tds.green_max, to: t.tds.amber_max, color: '#fdf1dc', opacity: 0.9 }
      ];
    } else {
      bands = [
        { from: t.ph.amber_min, to: t.ph.green_min, color: '#fdf1dc', opacity: 0.9 },
        { from: t.ph.green_min, to: t.ph.green_max, color: '#e4f6ec', opacity: 0.85 },
        { from: t.ph.green_max, to: t.ph.amber_max, color: '#fdf1dc', opacity: 0.9 }
      ];
    }

    const chart = window.Charts.lineChart({
      points, bands, color: meta.color, height: 188,
      valueFormat: (v) => (trendMetric === 'ph' ? v.toFixed(1) : Math.round(v)),
      lastLabel: 'now'
    });

    return frag(
      h('div', { class: 'card-head' },
        h('div', null,
          h('h2', null, 'Estate trend — last 24 hours'),
          h('p', { class: 'small muted' }, `Mean across all reporting nodes · ${meta.unit}`)
        ),
        h('div', { class: 'seg' },
          Object.entries(METRIC_META).map(([k, m]) => h('button', {
            class: trendMetric === k ? 'active' : '', onclick: () => { trendMetric = k; paint(); }
          }, m.label))
        )
      ),
      h('div', { class: 'card-body' },
        h('div', { class: 'chart-box' }, chart),
        h('div', { class: 'chart-legend', style: { marginTop: '10px' } },
          h('span', null, h('i', { style: { background: '#e4f6ec' } }), 'Safe band'),
          h('span', null, h('i', { style: { background: '#fdf1dc' } }), 'Caution band'),
          h('span', null, h('i', { style: { background: '#fdeaea' } }), 'Unsafe'),
          h('span', null, h('i', { style: { background: meta.color } }), `Mean ${meta.label}`)
        )
      )
    );
  }

  function alertsCard() {
    const open = data.alerts || [];
    return frag(
      h('div', { class: 'card-head' },
        h('div', null, h('h2', null, 'Active alerts'),
          h('p', { class: 'small muted' }, open.length ? 'Newest first' : 'Everything is clear')),
        A.App.user.role === 'resident' ? h('span', { class: 'pill grey' }, 'Read only') : h('a', { class: 'btn btn-ghost btn-sm', href: '#/alerts' }, 'Open queue', icon('chevron'))
      ),
      open.length ? h('div', null, open.slice(0, 5).map((a) => h('div', { class: `alert-item ${a.severity}` },
        h('div', { class: 'a-ico' }, icon(a.severity === 'critical' ? 'alert' : a.severity === 'warning' ? 'bell' : 'activity')),
        h('div', { class: 'grow', style: { minWidth: 0 } },
          h('div', { class: 'row', style: { gap: '7px', marginBottom: '2px' } },
            statusPill(a.severity),
            h('span', { class: 'tiny faint' }, relTime(a.created_at))
          ),
          h('div', { class: 'small', style: { color: 'var(--ink-2)' } }, a.message),
          h('div', { class: 'tiny faint', style: { marginTop: '3px' } }, `${a.device_name || 'Estate'} · ${a.zone_name || 'Unassigned'}`)
        )
      ))) : emptyState({
        iconName: 'shield', title: 'No open alerts',
        message: 'Every reporting node is inside its safe band. The traffic lights are showing green.'
      })
    );
  }

  function zoneStatusFor(zone) {
    const inZone = data.devices.filter((d) => d.zone_id === zone.id && d.reading && d.status !== 'offline');
    if (!inZone.length) return { status: 'unknown', label: 'No data' };
    const worst = inZone.some((d) => d.reading.status === 'red') ? 'red'
      : inZone.some((d) => d.reading.status === 'amber') ? 'amber' : 'green';
    return { status: worst };
  }

  function zonesSection() {
    return h('div', { class: 'card' },
      h('div', { class: 'card-head' },
        h('div', null, h('h2', null, 'Zones'), h('p', { class: 'small muted' }, 'Traffic-light state rolled up from the nodes in each zone')),
        h('a', { class: 'btn btn-ghost btn-sm', href: '#/zones' }, 'Manage zones', icon('chevron'))
      ),
      h('div', { class: 'card-body' },
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(232px, 1fr))', gap: '12px' } },
          data.zones.map((z) => {
            const st = zoneStatusFor(z);
            return h('div', { class: 'zone-card', style: { border: '1px solid var(--line-2)', borderRadius: '11px', background: '#fbfdfe' } },
              h('div', { class: 'zc-top' },
                h('div', null,
                  h('h3', null, z.name),
                  h('div', { class: 'zc-meta' }, `${z.code} · ${z.household_count} households`)
                ),
                trafficLight(st.status === 'unknown' ? null : st.status)
              ),
              h('div', { class: 'row row-wrap', style: { gap: '6px' } },
                h('span', { class: 'pill grey' }, `${z.device_count} nodes`),
                z.status === 'green' ? h('span', { class: 'pill green' }, 'All clear')
                  : z.status === 'amber' ? h('span', { class: 'pill amber' }, 'Caution')
                    : z.status === 'red' ? h('span', { class: 'pill red' }, 'Unsafe') : h('span', { class: 'pill grey' }, 'No data'),
                z.last_reading ? h('span', { class: 'pill grey' }, relTime(z.last_reading)) : null
              )
            );
          })
        )
      )
    );
  }

  function nodesSection() {
    const rows = data.devices.slice().sort((a, b) => {
      const rank = { red: 0, amber: 1, green: 2 };
      const ra = a.status === 'offline' ? -1 : rank[a.reading ? a.reading.status : 'green'];
      const rb = b.status === 'offline' ? -1 : rank[b.reading ? b.reading.status : 'green'];
      return ra - rb;
    });
    return h('div', { class: 'card' },
      h('div', { class: 'card-head' },
        h('div', null, h('h2', null, 'Sensor nodes'), h('p', { class: 'small muted' }, 'Live values from the ESP32 fleet')),
        h('div', { class: 'row' },
          h('button', { class: 'btn btn-ghost btn-sm', onclick: refresh, title: 'Reload' }, icon('refresh'), 'Refresh'),
          h('a', { class: 'btn btn-ghost btn-sm', href: '#/devices' }, 'All nodes', icon('chevron'))
        )
      ),
      h('div', { class: 'table-wrap' },
        h('table', { class: 'data' },
          h('thead', null, h('tr', null,
            h('th', null, 'Node'), h('th', null, 'Light'), h('th', null, 'Turbidity'),
            h('th', null, 'TDS'), h('th', null, 'pH'), h('th', null, 'Valve'), h('th', null, 'Last sample')
          )),
          h('tbody', null, rows.map((d) => {
            const r = d.reading;
            const bands = bandOf(r);
            return h('tr', null,
              h('td', null,
                h('div', { style: { fontWeight: '570' } }, d.name),
                h('div', { class: 'tiny faint' }, `${d.code} · ${d.zone_name}`)
              ),
              h('td', null, d.status === 'offline' ? statusLamp('neutral', 'Offline') : d.status === 'maintenance' ? statusPill('maintenance') : statusLamp(r ? r.status : null)),
              h('td', { class: bands.turbidity !== 'green' ? `metric b-${bands.turbidity}` : '' },
                h('span', { class: 'mono' }, r ? `${r.turbidity_ntu} NTU` : '—')),
              h('td', { class: bands.tds !== 'green' ? `metric b-${bands.tds}` : '' },
                h('span', { class: 'mono' }, r ? `${Math.round(r.tds_ppm)} ppm` : '—')),
              h('td', { class: bands.ph !== 'green' ? `metric b-${bands.ph}` : '' },
                h('span', { class: 'mono' }, r ? r.ph.toFixed(2) : '—')),
              h('td', null, d.valves.length
                ? h('span', { class: `pill ${d.valves.some((v) => v.state === 'closed') ? 'red' : 'green'}` },
                  d.valves.some((v) => v.state === 'closed') ? 'Closed' : 'Open')
                : h('span', { class: 'faint tiny' }, 'none')),
              h('td', null, h('span', { class: 'small muted' }, r ? relTime(r.recorded_at) : 'no data'))
            );
          }))
        )
      )
    );
  }

  function bandOf(r) {
    const t = data.thresholds;
    if (!r) return { turbidity: 'neutral', tds: 'neutral', ph: 'neutral' };
    return {
      turbidity: r.turbidity_ntu <= t.turbidity.green_max ? 'green' : r.turbidity_ntu <= t.turbidity.amber_max ? 'amber' : 'red',
      tds: r.tds_ppm <= t.tds.green_max ? 'green' : r.tds_ppm <= t.tds.amber_max ? 'amber' : 'red',
      ph: (r.ph >= t.ph.green_min && r.ph <= t.ph.green_max) ? 'green' : (r.ph >= t.ph.amber_min && r.ph <= t.ph.amber_max) ? 'amber' : 'red'
    };
  }

  async function refresh() {
    data = await A.api('/dashboard', { quiet: true });
    A.updateAlertBadge(data.stats.open_alerts);
    paint();
    A.toast('Dashboard refreshed', 'info', 1800);
  }

  A.App.pages.overview = {
    title: 'Overview',
    crumb: 'Monitoring',
    render
  };
})();
