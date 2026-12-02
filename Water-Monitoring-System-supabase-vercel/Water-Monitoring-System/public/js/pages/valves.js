/* ============================================================
   Page: Valves — PVC actuators, auto-shutoff, manual override
   ============================================================ */
'use strict';
(function () {
  const A = window.Aqua;
  const { h, icon, relTime, emptyState, statusPill } = A;

  let rows = [], devices = [];
  const canEdit = () => ['admin', 'operator'].includes(A.App.user.role);
  const canDelete = () => A.App.user.role === 'admin';

  async function render() {
    const wrap = h('div', { class: 'stack' });
    const [v, d] = await Promise.all([A.api('/valves'), A.api('/devices')]);
    rows = v.valves;
    devices = d.devices;

    const closed = rows.filter((r) => r.state === 'closed').length;
    const auto = rows.filter((r) => r.mode === 'auto').length;

    wrap.appendChild(A.pageHeader({
      title: 'Valves & actuators',
      subtitle: '12 V motorised PVC ball and gate valves driven through an L298N H-bridge. In auto mode a red reading closes the valve.',
      actions: canEdit() ? [h('button', { class: 'btn', onclick: () => editModal(null) }, icon('plus'), 'Add valve')] : null
    }));

    wrap.appendChild(h('div', { class: 'kpi-grid', style: { gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' } },
      h('div', { class: 'card kpi' },
        h('div', { class: 'kpi-ico', style: { background: 'var(--green-soft)', color: 'var(--green)' } }, icon('valve')),
        h('span', { class: 'kpi-label' }, 'Valves open'), h('span', { class: 'kpi-value' }, String(rows.length - closed)),
        h('span', { class: 'kpi-meta' }, `of ${rows.length} total`)),
      h('div', { class: 'card kpi' },
        h('div', { class: 'kpi-ico', style: { background: 'var(--red-soft)', color: 'var(--red)' } }, icon('valve')),
        h('span', { class: 'kpi-label' }, 'Closed / isolating'), h('span', { class: 'kpi-value' }, String(closed)),
        h('span', { class: 'kpi-meta' }, closed ? 'Flow interrupted downstream' : 'Full flow to residents')),
      h('div', { class: 'card kpi' },
        h('div', { class: 'kpi-ico', style: { background: 'var(--brand-soft)', color: 'var(--brand)' } }, icon('shield')),
        h('span', { class: 'kpi-label' }, 'Auto-shutoff armed'), h('span', { class: 'kpi-value' }, String(auto)),
        h('span', { class: 'kpi-meta' }, 'Auto mode + shutoff enabled'))
    ));

    wrap.appendChild(rows.length ? h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('div', null, h('h2', null, 'Fleet'), h('p', { class: 'small muted' }, 'Toggle a valve to send the drive pulse to the actuator'))),
      h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
        h('thead', null, h('tr', null,
          h('th', null, 'Valve'), h('th', null, 'Node'), h('th', null, 'State'), h('th', null, 'Mode'),
          h('th', null, 'Auto-shutoff'), h('th', null, 'Last action'), h('th', null, '')
        )),
        h('tbody', null, rows.map(row))
      ))
    ) : h('div', { class: 'card' }, emptyState({
      iconName: 'valve', title: 'No valves registered',
      message: 'Add the isolation valve that sits in the PVC chamber for a node.',
      action: canEdit() ? h('button', { class: 'btn btn-sm', onclick: () => editModal(null) }, 'Add valve') : null
    })));

    return wrap;
  }

  function row(v) {
    const statePill = h('span', { class: `pill ${v.state === 'closed' ? 'red' : 'green'}` }, A.cap(v.state));
    return h('tr', { dataset: { valve: v.id } },
      h('td', null,
        h('div', { style: { fontWeight: '560' } }, v.name),
        h('div', { class: 'tiny faint' }, `${v.actuator || '—'} · ${v.driver || '—'}`)
      ),
      h('td', null, h('div', { class: 'small' }, v.device_name || '—'), h('div', { class: 'tiny faint' }, v.device_code || '')),
      h('td', null, statePill),
      h('td', null, statusPill(v.mode)),
      h('td', null, v.auto_shutoff
        ? h('span', { class: 'pill green' }, 'Armed')
        : h('span', { class: 'pill grey' }, 'Off')),
      h('td', null, h('span', { class: 'small muted' }, relTime(v.last_action_at))),
      h('td', null, h('div', { class: 'td-actions' },
        canEdit() ? h('button', {
          class: `btn btn-sm ${v.state === 'closed' ? '' : 'btn-ghost'}`,
          onclick: (e) => toggle(v, e.currentTarget)
        }, icon('power'), v.state === 'closed' ? 'Open' : 'Close') : null,
        canEdit() ? h('button', {
          class: 'btn btn-quiet btn-sm', title: 'Toggle auto/manual',
          onclick: async () => {
            await A.api(`/valves/${v.id}`, { method: 'PATCH', body: { mode: v.mode === 'auto' ? 'manual' : 'auto' } });
            v.mode = v.mode === 'auto' ? 'manual' : 'auto';
            A.toast(`${v.name} now ${v.mode}`, 'info', 2000);
            A.router();
          }
        }, v.mode === 'auto' ? 'Manual' : 'Auto') : null,
        canEdit() ? h('button', { class: 'btn btn-quiet btn-icon', title: 'Edit', onclick: () => editModal(v) }, icon('edit')) : null,
        canDelete() ? h('button', { class: 'btn btn-quiet btn-icon', title: 'Delete', style: { color: 'var(--red)' }, onclick: () => remove(v) }, icon('trash')) : null
      ))
    );
  }

  async function toggle(v, btn) {
    const next = v.state === 'closed' ? 'open' : 'closed';
    const prev = v.state;
    // optimistic: flip the DOM immediately
    v.state = next;
    const pill = btn.closest('tr').querySelector('td:nth-child(3) .pill');
    if (pill) { pill.className = `pill ${next === 'closed' ? 'red' : 'green'}`; pill.textContent = A.cap(next); }
    btn.innerHTML = '';
    btn.append(h('span', { class: 'spinner dark' }));
    try {
      await A.api(`/valves/${v.id}`, { method: 'PATCH', body: { state: next } });
      A.toast(`${v.name} ${next === 'closed' ? 'closed — flow interrupted' : 'opened'}`, next === 'closed' ? 'info' : 'ok', 2400);
      A.router();
    } catch {
      v.state = prev;
      if (pill) { pill.className = `pill ${prev === 'closed' ? 'red' : 'green'}`; pill.textContent = A.cap(prev); }
      btn.innerHTML = '';
      btn.append(icon('power'), prev === 'closed' ? 'Open' : 'Close');
    }
  }

  function editModal(v) {
    const name = h('input', { class: 'input', value: v ? v.name : '', required: true, placeholder: 'Block B isolation valve' });
    const dev = h('select', { class: 'select', required: true }, h('option', { value: '' }, 'Select a node…'),
      devices.map((d) => h('option', { value: String(d.id), selected: v && v.device_id === d.id }, `${d.name} · ${d.code}`)));
    const state = h('select', { class: 'select' }, ['open', 'closed'].map((s) => h('option', { value: s, selected: (v ? v.state : 'open') === s }, A.cap(s))));
    const mode = h('select', { class: 'select' }, ['auto', 'manual'].map((s) => h('option', { value: s, selected: (v ? v.mode : 'auto') === s }, A.cap(s))));
    const auto = h('input', { type: 'checkbox', checked: v ? !!v.auto_shutoff : true });
    const actuator = h('input', { class: 'input', value: v ? v.actuator || '' : '12V DC motorised ball valve (PVC)' });
    const driver = h('input', { class: 'input', value: v ? v.driver || '' : 'L298N dual H-bridge' });

    A.openModal({
      title: v ? 'Edit valve' : 'Add a valve',
      subtitle: 'The ESP32 drives the actuator through the H-bridge; state is mirrored here for the committee.',
      submitLabel: v ? 'Save changes' : 'Add valve',
      body: () => frag(
        h('div', { class: 'field' }, h('label', null, 'Valve name'), name),
        h('div', { class: 'field' }, h('label', null, 'Sensor node'), dev),
        h('div', { class: 'grid-2' },
          h('div', { class: 'field' }, h('label', null, 'Initial state'), state),
          h('div', { class: 'field' }, h('label', null, 'Mode'), mode)
        ),
        h('div', { class: 'field' }, h('label', { class: 'check' }, auto, 'Close automatically when a reading is RED')),
        h('div', { class: 'grid-2' },
          h('div', { class: 'field' }, h('label', null, 'Actuator'), actuator),
          h('div', { class: 'field' }, h('label', null, 'Driver'), driver)
        )
      ),
      onSubmit: async () => {
        const body = {
          device_id: dev.value || null, name: name.value.trim(), state: state.value, mode: mode.value,
          auto_shutoff: auto.checked, actuator: actuator.value, driver: driver.value
        };
        if (v) await A.api(`/valves/${v.id}`, { method: 'PATCH', body });
        else await A.api('/valves', { method: 'POST', body });
        A.toast(v ? 'Valve updated' : 'Valve added', 'ok');
        A.router();
        return true;
      }
    });
  }

  async function remove(v) {
    const ok = await A.confirmDialog({
      title: 'Delete valve?', message: `Remove “${v.name}” from ${v.device_name || 'its node'}?`, confirmLabel: 'Delete valve'
    });
    if (!ok) return;
    await A.api(`/valves/${v.id}`, { method: 'DELETE' });
    A.toast('Valve removed', 'ok');
    A.router();
  }

  window.valvesModule = null;
  A.App.pages.valves = { title: 'Valves', crumb: 'Monitoring', render };
})();
