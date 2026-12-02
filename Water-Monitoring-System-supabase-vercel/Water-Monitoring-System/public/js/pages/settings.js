/* ============================================================
   Page: Thresholds & site settings (admin only)
   ============================================================ */
'use strict';
(function () {
  const A = window.Aqua;
  const { h, icon, relTime, emptyState } = A;

  let cfg, audit = [];

  async function render() {
    const wrap = h('div', { class: 'stack' });
    const [s, a] = await Promise.all([A.api('/settings'), A.api('/audit').catch(() => ({ entries: [] }))]);
    cfg = s;
    audit = a.entries || [];

    wrap.appendChild(A.pageHeader({
      title: 'Thresholds & settings',
      subtitle: 'The bands that decide green, amber and red. Changes apply to the next sample that arrives.',
      actions: [h('button', { class: 'btn btn-ghost', onclick: () => simulate() }, icon('refresh'), 'Run simulator tick')]
    }));

    wrap.appendChild(h('div', { class: 'row row-wrap', style: { alignItems: 'flex-start', gap: '16px' } },
      h('div', { class: 'card grow', style: { flex: '2 1 520px', minWidth: '320px' } }, thresholdForm()),
      h('div', { class: 'stack', style: { flex: '1 1 320px', minWidth: '300px' } }, siteForm(), simulatorCard())
    ));

    wrap.appendChild(auditCard());
    return wrap;
  }

  function bandEditor(key, title, unit, fields) {
    const val = (f) => cfg.thresholds[key][f];
    const input = (f, label, hint) => h('div', { class: 'field', style: { marginBottom: '10px' } },
      h('label', null, label),
      h('input', { class: 'input', type: 'number', step: '0.1', value: val(f), dataset: { key, field: f } }),
      hint ? h('span', { class: 'hint' }, hint) : null
    );
    return h('div', { style: { border: '1px solid var(--line-2)', borderRadius: '11px', padding: '14px', background: '#fbfdfe' } },
      h('div', { class: 'spread', style: { marginBottom: '10px' } },
        h('div', null, h('h3', null, title), h('div', { class: 'tiny faint mono' }, unit)),
        A.trafficLight(null)
      ),
      h('div', { class: 'grid-2' }, fields.map((f) => input(f.key, f.label, f.hint)))
    );
  }

  function thresholdForm() {
    const t = cfg.thresholds;
    const turbidity = bandEditor('turbidity', 'Turbidity', 'NTU — WHO ≤ 5 NTU', [
      { key: 'green_max', label: 'Green up to', hint: 'WHO: ≤ 5 NTU' },
      { key: 'amber_max', label: 'Amber up to', hint: 'Above this → red' }
    ]);
    const tds = bandEditor('tds', 'Total Dissolved Solids', 'ppm — WHO ≤ 500', [
      { key: 'green_max', label: 'Green up to', hint: 'WHO: ≤ 500 ppm' },
      { key: 'amber_max', label: 'Amber up to', hint: 'Above this → red' }
    ]);
    const ph = bandEditor('ph', 'pH', 'dimensionless — WHO 6.5 – 8.5', [
      { key: 'amber_min', label: 'Amber from' },
      { key: 'green_min', label: 'Green from' },
      { key: 'green_max', label: 'Green to' },
      { key: 'amber_max', label: 'Amber to' }
    ]);

    return frag(
      h('div', { class: 'card-head' },
        h('div', null, h('h2', null, 'Grading bands'),
          h('p', { class: 'small muted' }, 'Defaults follow the WHO Guidelines for Drinking-water Quality, 4th edition.')),
        h('span', { class: 'pill brand' }, cfg.site.standard || 'WHO GDWQ')
      ),
      h('div', { class: 'card-body stack' },
        turbidity, tds, ph,
        h('div', { class: 'row', style: { justifyContent: 'flex-end', gap: '9px' } },
          h('button', { class: 'btn btn-ghost', onclick: () => resetDefaults() }, 'Restore WHO defaults'),
          h('button', { class: 'btn', onclick: (e) => saveThresholds(e.currentTarget) }, icon('check'), 'Save thresholds')
        )
      )
    );
  }

  async function saveThresholds(btn) {
    const payload = JSON.parse(JSON.stringify(cfg.thresholds));
    document.querySelectorAll('[data-key][data-field]').forEach((el) => {
      payload[el.dataset.key][el.dataset.field] = Number(el.value);
    });
    // sanity: green bounds must sit inside amber bounds
    const t = payload;
    if (t.turbidity.green_max > t.turbidity.amber_max) return A.toast('Turbidity: green limit must be below the amber limit', 'err');
    if (t.tds.green_max > t.tds.amber_max) return A.toast('TDS: green limit must be below the amber limit', 'err');
    if (t.ph.green_min < t.ph.amber_min || t.ph.green_max > t.ph.amber_max || t.ph.green_min >= t.ph.green_max) {
      return A.toast('pH: the green band must sit inside the amber band', 'err');
    }
    btn.disabled = true; btn.innerHTML = ''; btn.append(h('span', { class: 'spinner' }), ' Saving…');
    const res = await A.api('/settings', { method: 'PATCH', body: { thresholds: payload } });
    cfg.thresholds = res.thresholds;
    A.App.thresholds = res.thresholds;
    A.toast('Thresholds saved — next sample will be graded with these bands', 'ok');
    A.router();
  }

  async function resetDefaults() {
    const res = await A.api('/settings', { method: 'PATCH', body: { thresholds: {
      turbidity: { green_max: 5, amber_max: 10 },
      tds: { green_max: 500, amber_max: 1000 },
      ph: { amber_min: 6.0, green_min: 6.5, green_max: 8.5, amber_max: 9.0 }
    } } });
    cfg.thresholds = res.thresholds;
    A.App.thresholds = res.thresholds;
    A.toast('WHO defaults restored', 'info');
    A.router();
  }

  function siteForm() {
    const field = (label, key, placeholder) => h('div', { class: 'field' },
      h('label', null, label),
      h('input', { class: 'input', value: cfg.site[key] || '', dataset: { site: key }, placeholder: placeholder || '' })
    );
    return frag(
      h('div', { class: 'card-head' }, h('div', null, h('h2', null, 'Site profile'))),
      h('div', { class: 'card-body' },
        field('Estate name', 'estate'),
        field('County / region', 'county'),
        field('Operating body', 'operator'),
        field('Standard referenced', 'standard'),
        h('button', { class: 'btn btn-block', onclick: async (e) => {
          const body = {};
          document.querySelectorAll('[data-site]').forEach((el) => { body[el.dataset.site] = el.value; });
          const res = await A.api('/settings', { method: 'PATCH', body: { site: body } });
          cfg.site = res.site; A.App.site = res.site;
          A.toast('Site profile saved', 'ok');
        } }, 'Save profile')
      )
    );
  }

  function simulatorCard() {
    const enabled = !!(cfg.simulator && cfg.simulator.enabled === true);
    return frag(
      h('div', { class: 'card-head' }, h('div', null, h('h2', null, 'Demo simulator'))),
      h('div', { class: 'card-body' },
        h('p', { class: 'small muted', style: { marginBottom: '12px' } },
          'Emits a believable sample from every online node every 20 seconds so the dashboard keeps moving without hardware attached.'),
        h('div', { class: 'row', style: { gap: '10px' } },
          h('span', { class: `pill ${enabled ? 'green' : 'grey'}` }, enabled ? 'Running' : 'Paused'),
          h('button', {
            class: 'btn btn-ghost btn-sm', onclick: async () => {
              const res = await A.api('/settings', { method: 'PATCH', body: { simulator: { enabled: !enabled } } });
              cfg.simulator = res.simulator;
              A.toast(`Simulator ${enabled ? 'paused' : 'resumed'}`, 'info');
              A.router();
            }
          }, enabled ? 'Pause' : 'Resume')
        )
      )
    );
  }

  function auditCard() {
    return h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('div', null, h('h2', null, 'Recent activity'),
        h('p', { class: 'small muted' }, 'Every write is logged with the acting user.'))),
      audit.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
        h('thead', null, h('tr', null, h('th', null, 'When'), h('th', null, 'Who'), h('th', null, 'Action'), h('th', null, 'Entity'), h('th', null, 'Detail'))),
        h('tbody', null, audit.slice(0, 25).map((a) => h('tr', null,
          h('td', null, h('span', { class: 'small muted' }, relTime(a.created_at))),
          h('td', null, h('span', { class: 'small' }, a.user_name || 'system')),
          h('td', null, h('span', { class: 'pill grey' }, a.action)),
          h('td', null, h('span', { class: 'small muted' }, `${a.entity}${a.entity_id ? ' #' + a.entity_id : ''}`)),
          h('td', null, h('span', { class: 'small muted truncate', style: { maxWidth: '300px', display: 'inline-block' } }, a.detail || '—'))
        )))
      )) : emptyState({ iconName: 'clock', title: 'No activity recorded yet' })
    );
  }

  async function simulate() {
    await A.api('/simulate', { method: 'POST', body: { ticks: 3 } });
    A.toast('Simulated 3 device sweeps', 'ok', 2200);
    A.router();
  }

  A.App.pages.settings = { title: 'Thresholds', crumb: 'Administration', render };
})();
