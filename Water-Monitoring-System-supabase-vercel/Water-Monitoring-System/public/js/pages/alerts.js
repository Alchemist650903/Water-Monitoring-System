/* ============================================================
   Page: Alerts — acknowledgement / resolution queue
   ============================================================ */
'use strict';
(function () {
  const A = window.Aqua;
  const { h, icon, relTime, fmtTime, statusPill, emptyState } = A;

  let rows = [], statusFilter = 'open', severityFilter = 'all', devices = [], zones = [];
  let listEl = null;
  const canEdit = () => ['admin', 'operator'].includes(A.App.user.role);
  const canDelete = () => A.App.user.role === 'admin';

  async function render() {
    const wrap = h('div', { class: 'stack' });
    const [a, d, z] = await Promise.all([A.api('/alerts?status=all'), A.api('/devices'), A.api('/zones')]);
    rows = a.alerts;
    devices = d.devices;
    zones = z.zones;
    A.updateAlertBadge(rows.filter((r) => r.status !== 'resolved').length);

    wrap.appendChild(A.pageHeader({
      title: 'Alert queue',
      subtitle: 'Turbidity, TDS, pH and valve events raised automatically by the monitoring rules.'
    }));
    wrap.appendChild(tabs());
    listEl = h('div', { id: 'alert-list' });
    wrap.appendChild(listEl);
    paint();
    return wrap;
  }

  function tabs() {
    const counts = {
      open: rows.filter((r) => r.status === 'open').length,
      acknowledged: rows.filter((r) => r.status === 'acknowledged').length,
      resolved: rows.filter((r) => r.status === 'resolved').length,
      all: rows.length
    };
    const bar = h('div', { class: 'spread', style: { marginBottom: '14px', flexWrap: 'wrap', gap: '10px' } },
      h('div', { class: 'tabs', style: { marginBottom: 0, borderBottom: 'none' } },
        [['open', 'Open'], ['acknowledged', 'Acknowledged'], ['resolved', 'Resolved'], ['all', 'All']].map(([k, label]) =>
          h('button', {
            class: `tab ${statusFilter === k ? 'active' : ''}`,
            onclick: () => { statusFilter = k; A.router(); }
          }, `${label} (${counts[k]})`))
      ),
      h('div', { class: 'row' },
        h('select', {
          class: 'select', style: { width: 'auto' },
          onchange: (e) => { severityFilter = e.target.value; paint(); }
        },
          h('option', { value: 'all' }, 'All severities'),
          ['critical', 'warning', 'info'].map((s) => h('option', { value: s, selected: severityFilter === s }, A.cap(s)))
        ),
        canEdit() ? h('button', { class: 'btn btn-ghost', onclick: () => newAlertModal() }, icon('plus'), 'Raise manually') : null
      )
    );
    return bar;
  }

  function filtered() {
    return rows.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (severityFilter !== 'all' && r.severity !== severityFilter) return false;
      return true;
    });
  }

  function paint() {
    const host = listEl;
    if (!host) return;
    A.clear(host);
    const data = filtered();
    if (!data.length) {
      host.appendChild(h('div', { class: 'card' }, emptyState({
        iconName: 'shield',
        title: statusFilter === 'resolved' ? 'Nothing resolved yet' : 'Queue is clear',
        message: statusFilter === 'resolved'
          ? 'Resolved alerts will appear here with the operator’s note.'
          : 'No alerts match these filters. The traffic lights are green.'
      })));
      return;
    }

    host.appendChild(h('div', { class: 'card' },
      h('div', { class: 'table-wrap' },
        h('table', { class: 'data' },
          h('thead', null, h('tr', null,
            h('th', null, 'Severity'), h('th', null, 'Alert'), h('th', null, 'Node'),
            h('th', null, 'Raised'), h('th', null, 'Status'), h('th', null, '')
          )),
          h('tbody', null, data.map((a) => h('tr', null,
            h('td', null, statusPill(a.severity)),
            h('td', { style: { maxWidth: '420px' } },
              h('div', { class: 'small' }, a.message),
              a.resolution_note ? h('div', { class: 'tiny', style: { color: 'var(--green)', marginTop: '3px' } }, `↳ ${a.resolution_note}`) : null,
              a.parameter ? h('div', { class: 'tiny faint', style: { marginTop: '2px' } },
                `${a.parameter}${a.value != null ? ` = ${a.value}` : ''}${a.threshold != null ? ` (limit ${a.threshold})` : ''}`) : null
            ),
            h('td', null,
              h('div', { class: 'small' }, a.device_name || '—'),
              h('div', { class: 'tiny faint' }, a.zone_name || 'Unassigned')),
            h('td', null,
              h('div', { class: 'small' }, relTime(a.created_at)),
              h('div', { class: 'tiny faint' }, a.acknowledged_by_name ? `ack · ${a.acknowledged_by_name}` : '')),
            h('td', null, statusPill(a.status)),
            h('td', null, h('div', { class: 'td-actions' },
              canEdit() && a.status === 'open' ? h('button', { class: 'btn btn-sm btn-ghost', onclick: (e) => act(a, 'acknowledged', e.currentTarget) }, 'Acknowledge') : null,
              canEdit() && a.status !== 'resolved' ? h('button', { class: 'btn btn-sm', onclick: () => resolveModal(a) }, 'Resolve') : null,
              canEdit() && a.status === 'resolved' ? h('button', { class: 'btn btn-quiet btn-sm', onclick: () => reopen(a) }, 'Reopen') : null,
              canDelete() ? h('button', { class: 'btn btn-quiet btn-icon', title: 'Delete', style: { color: 'var(--red)' }, onclick: () => remove(a) }, icon('trash')) : null
            ))
          )))
        )
      )
    ));
  }

  async function act(a, status, btn) {
    const prevStatus = a.status;
    a.status = status;
    if (btn) { btn.disabled = true; btn.textContent = 'Working…'; }
    try {
      await A.api(`/alerts/${a.id}`, { method: 'PATCH', body: { status } });
      A.toast(`Alert ${status}`, 'ok', 2200);
      paint();
    } catch {
      a.status = prevStatus;
      paint();
    }
  }

  function resolveModal(a) {
    const note = h('textarea', { class: 'textarea', placeholder: 'e.g. Backwashed the screen; turbidity back under 3 NTU at 14:20.' });
    A.openModal({
      title: 'Resolve alert',
      subtitle: a.message,
      submitLabel: 'Mark resolved',
      body: () => frag(
        h('div', { class: 'field' },
          h('label', null, 'What did you do?'),
          note,
          h('span', { class: 'hint' }, 'Stored on the alert record for the audit trail.')
        )
      ),
      onSubmit: async () => {
        await A.api(`/alerts/${a.id}`, { method: 'PATCH', body: { status: 'resolved', resolution_note: note.value || null } });
        a.status = 'resolved';
        a.resolution_note = note.value;
        A.toast('Alert resolved', 'ok');
        paint();
        return true;
      }
    });
  }

  async function reopen(a) {
    await A.api(`/alerts/${a.id}`, { method: 'PATCH', body: { status: 'open' } });
    a.status = 'open';
    A.toast('Alert reopened', 'info', 2000);
    paint();
  }

  async function remove(a) {
    const ok = await A.confirmDialog({ title: 'Delete alert?', message: a.message, confirmLabel: 'Delete alert' });
    if (!ok) return;
    await A.api(`/alerts/${a.id}`, { method: 'DELETE' });
    rows = rows.filter((r) => r.id !== a.id);
    A.toast('Alert deleted', 'ok');
    A.router();
  }

  function newAlertModal() {
    const dev = h('select', { class: 'select' }, h('option', { value: '' }, 'Estate-wide (no node)'),
      devices.map((d) => h('option', { value: String(d.id) }, `${d.name} · ${d.code}`)));
    const zone = h('select', { class: 'select' }, h('option', { value: '' }, 'No zone'), zones.map((z) => h('option', { value: String(z.id) }, z.name)));
    const sev = h('select', { class: 'select' }, ['warning', 'critical', 'info'].map((s) => h('option', { value: s }, A.cap(s))));
    const param = h('select', { class: 'select' }, ['turbidity', 'tds', 'ph', 'valve', 'other'].map((s) => h('option', { value: s }, A.cap(s))));
    const msg = h('textarea', { class: 'textarea', required: true, placeholder: 'Describe what the committee should know…' });

    A.openModal({
      title: 'Raise an alert manually',
      subtitle: 'For observations the sensors cannot see — e.g. a visible sheen on the tank.',
      submitLabel: 'Raise alert',
      body: () => frag(
        h('div', { class: 'grid-2' },
          h('div', { class: 'field' }, h('label', null, 'Node'), dev),
          h('div', { class: 'field' }, h('label', null, 'Zone'), zone)
        ),
        h('div', { class: 'grid-2' },
          h('div', { class: 'field' }, h('label', null, 'Severity'), sev),
          h('div', { class: 'field' }, h('label', null, 'Parameter'), param)
        ),
        h('div', { class: 'field' }, h('label', null, 'Message'), msg)
      ),
      onSubmit: async () => {
        await A.api('/alerts', {
          method: 'POST',
          body: {
            device_id: dev.value || null, zone_id: zone.value || null,
            severity: sev.value, parameter: param.value, message: msg.value.trim()
          }
        });
        A.toast('Alert raised', 'ok');
        A.router();
        return true;
      }
    });
  }

  A.App.pages.alerts = { title: 'Alerts', crumb: 'Operations', render };
})();
