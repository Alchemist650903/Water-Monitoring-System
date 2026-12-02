/* ============================================================
   Page: Zones — estate clusters served by the network
   ============================================================ */
'use strict';
(function () {
  const A = window.Aqua;
  const { h, icon, relTime, trafficLight, emptyState } = A;

  let rows = [], devices = [], statusMap = {};
  const canEdit = () => ['admin', 'operator'].includes(A.App.user.role);
  const canDelete = () => A.App.user.role === 'admin';

  async function render() {
    const wrap = h('div', { class: 'stack' });
    const [z, d, dash] = await Promise.all([A.api('/zones'), A.api('/devices'), A.api('/dashboard')]);
    rows = z.zones;
    devices = d.devices;
    statusMap = Object.fromEntries((dash.zones || []).map((zz) => [zz.id, zz]));

    wrap.appendChild(A.pageHeader({
      title: 'Zones',
      subtitle: 'Lurambi Estate is split into distribution zones. Each zone inherits the worst traffic-light state of its nodes.',
      actions: canEdit() ? [h('button', { class: 'btn', onclick: () => editModal(null) }, icon('plus'), 'Add zone')] : null
    }));

    if (!rows.length) {
      wrap.appendChild(h('div', { class: 'card' }, emptyState({
        iconName: 'map', title: 'No zones defined',
        message: 'Create a zone to group sensor nodes and roll up their safety state for residents.',
        action: canEdit() ? h('button', { class: 'btn btn-sm', onclick: () => editModal(null) }, 'Add zone') : null
      })));
      return wrap;
    }

    wrap.appendChild(h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(298px, 1fr))', gap: '14px' } },
      rows.map(card)));
    return wrap;
  }

  function card(z) {
    const inZone = devices.filter((d) => d.zone_id === z.id);
    const worst = inZone.length
      ? (inZone.some((d) => d.reading && d.reading.status === 'red') ? 'red'
        : inZone.some((d) => d.reading && d.reading.status === 'amber') ? 'amber' : 'green')
      : null;
    const last = inZone.map((d) => d.reading && d.reading.recorded_at).filter(Boolean).sort().pop();

    return h('div', { class: 'card zone-card' },
      h('div', { class: 'zc-top' },
        h('div', { class: 'grow', style: { minWidth: 0 } },
          h('h3', null, z.name),
          h('div', { class: 'zc-meta mono' }, z.code)
        ),
        trafficLight(worst)
      ),
      h('p', { class: 'small muted', style: { minHeight: '34px' } }, z.description || 'No description yet.'),
      h('div', { class: 'row row-wrap', style: { gap: '6px' } },
        h('span', { class: 'pill grey' }, `${z.household_count} households`),
        h('span', { class: 'pill grey' }, `${inZone.length} nodes`),
        z.elevation_m ? h('span', { class: 'pill grey' }, `${z.elevation_m} m`) : null,
        worst === 'green' ? h('span', { class: 'pill green' }, 'All clear')
          : worst === 'amber' ? h('span', { class: 'pill amber' }, 'Caution')
            : worst === 'red' ? h('span', { class: 'pill red' }, 'Unsafe') : h('span', { class: 'pill grey' }, 'No data')
      ),
      h('div', { class: 'tiny faint' }, last ? `Last sample ${relTime(last)}` : 'No samples yet'),
      h('div', { class: 'row', style: { gap: '6px', borderTop: '1px solid var(--line-2)', paddingTop: '10px' } },
        h('button', { class: 'btn btn-ghost btn-sm grow', onclick: () => showNodes(z, inZone) }, icon('cpu'), 'Nodes'),
        canEdit() ? h('button', { class: 'btn btn-quiet btn-icon', title: 'Edit', onclick: () => editModal(z) }, icon('edit')) : null,
        canDelete() ? h('button', { class: 'btn btn-quiet btn-icon', title: 'Delete', style: { color: 'var(--red)' }, onclick: () => remove(z) }, icon('trash')) : null
      )
    );
  }

  function showNodes(z, inZone) {
    A.openModal({
      title: z.name,
      subtitle: `${inZone.length} node${inZone.length === 1 ? '' : 's'} reporting into this zone`,
      hideFooter: true,
      body: () => inZone.length
        ? frag(h('div', { class: 'stack-sm' }, inZone.map((d) => h('div', { class: 'row', style: { gap: '10px', padding: '9px 11px', border: '1px solid var(--line-2)', borderRadius: '9px' } },
          trafficLight(d.reading ? d.reading.status : null),
          h('div', { class: 'grow', style: { minWidth: 0 } },
            h('div', { style: { fontWeight: '560', fontSize: '.875rem' } }, d.name),
            h('div', { class: 'tiny faint' }, d.location || d.code)),
          A.statusPill(d.status)
        ))))
        : emptyState({ iconName: 'cpu', title: 'No nodes in this zone', message: 'Provision a sensor node and assign it to this zone.' })
    });
  }

  function editModal(z) {
    const name = h('input', { class: 'input', value: z ? z.name : '', required: true, placeholder: 'e.g. Mahiakalo Lane' });
    const code = h('input', { class: 'input', value: z ? z.code : 'LRB-', required: true, style: { textTransform: 'uppercase' } });
    const desc = h('textarea', { class: 'textarea', placeholder: 'What does this zone cover?' }, z ? z.description || '' : '');
    const hh = h('input', { class: 'input', type: 'number', min: '0', value: z ? z.household_count : 0 });
    const elev = h('input', { class: 'input', type: 'number', value: z && z.elevation_m ? z.elevation_m : '' , placeholder: '1524' });

    A.openModal({
      title: z ? 'Edit zone' : 'Add a zone',
      submitLabel: z ? 'Save changes' : 'Create zone',
      body: () => frag(
        h('div', { class: 'grid-2' },
          h('div', { class: 'field' }, h('label', null, 'Zone name'), name),
          h('div', { class: 'field' }, h('label', null, 'Code'), code)
        ),
        h('div', { class: 'field' }, h('label', null, 'Description'), desc),
        h('div', { class: 'grid-2' },
          h('div', { class: 'field' }, h('label', null, 'Households'), hh),
          h('div', { class: 'field' }, h('label', null, 'Elevation (m)'), elev)
        )
      ),
      onSubmit: async () => {
        const body = {
          name: name.value.trim(), code: code.value.trim(), description: desc.value || null,
          household_count: Number(hh.value) || 0, elevation_m: elev.value ? Number(elev.value) : null
        };
        if (z) {
          const res = await A.api(`/zones/${z.id}`, { method: 'PATCH', body });
          const i = rows.findIndex((r) => r.id === z.id);
          rows[i] = { ...rows[i], ...res.zone };
          A.toast('Zone updated', 'ok');
        } else {
          const res = await A.api('/zones', { method: 'POST', body });
          rows.push({ ...res.zone, device_count: 0 });
          A.toast('Zone created', 'ok');
        }
        A.router();
        return true;
      }
    });
  }

  async function remove(z) {
    const ok = await A.confirmDialog({
      title: 'Delete zone?',
      message: `“${z.name}” will be removed. Nodes in this zone become unassigned; their readings are kept.`,
      confirmLabel: 'Delete zone'
    });
    if (!ok) return;
    await A.api(`/zones/${z.id}`, { method: 'DELETE' });
    A.toast('Zone deleted', 'ok');
    A.router();
  }

  A.App.pages.zones = { title: 'Zones', crumb: 'Monitoring', render };
})();
