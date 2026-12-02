/* ============================================================
   Page: Water orders — residents request treated water / fittings
   ============================================================ */
'use strict';
(function () {
  const A = window.Aqua;
  const { h, icon, relTime, fmtDate, statusPill, emptyState, money } = A;

  let rows = [], zones = [], bodyEl = null;
  const role = () => A.App.user.role;
  const isResident = () => role() === 'resident';
  const canManage = () => ['admin', 'operator'].includes(role());

  const CATALOGUE = [
    { item: '20 L treated drinking water (refill)', price: 120 },
    { item: '5 L emergency boil-water pack', price: 90 },
    { item: 'Bulk 200 L potable tanker delivery', price: 3500 },
    { item: 'Water quality test kit (pH + TDS strips)', price: 450 },
    { item: 'Household sediment pre-filter cartridge', price: 850 },
    { item: 'PVC valve maintenance visit', price: 0 }
  ];
  const STATUSES = ['pending', 'confirmed', 'dispatched', 'delivered', 'cancelled'];

  async function render() {
    const wrap = h('div', { class: 'stack' });
    const [o, z] = await Promise.all([A.api('/orders'), A.api('/zones')]);
    rows = o.orders;
    zones = z.zones;

    wrap.appendChild(A.pageHeader({
      title: isResident() ? 'My water orders' : 'Water orders',
      subtitle: isResident()
        ? 'Request treated water, test kits or a maintenance visit. The committee confirms within one working day.'
        : 'Queue of resident requests. Update status as deliveries move through the estate.',
      actions: [h('button', { class: 'btn', onclick: () => editModal(null) }, icon('plus'), isResident() ? 'New request' : 'Create order')]
    }));

    const counts = STATUSES.reduce((acc, s) => { acc[s] = rows.filter((r) => r.status === s).length; return acc; }, {});
    wrap.appendChild(h('div', { class: 'kpi-grid', style: { gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))' } },
      h('div', { class: 'card kpi' },
        h('div', { class: 'kpi-ico', style: { background: 'var(--amber-soft)', color: 'var(--amber)' } }, icon('inbox')),
        h('span', { class: 'kpi-label' }, 'Pending'), h('span', { class: 'kpi-value' }, String(counts.pending)),
        h('span', { class: 'kpi-meta' }, 'awaiting confirmation')),
      h('div', { class: 'card kpi' },
        h('div', { class: 'kpi-ico', style: { background: 'var(--blue-soft)', color: 'var(--blue)' } }, icon('box')),
        h('span', { class: 'kpi-label' }, 'In progress'), h('span', { class: 'kpi-value' }, String(counts.confirmed + counts.dispatched)),
        h('span', { class: 'kpi-meta' }, 'confirmed or dispatched')),
      h('div', { class: 'card kpi' },
        h('div', { class: 'kpi-ico', style: { background: 'var(--green-soft)', color: 'var(--green)' } }, icon('check')),
        h('span', { class: 'kpi-label' }, 'Delivered'), h('span', { class: 'kpi-value' }, String(counts.delivered)),
        h('span', { class: 'kpi-meta' }, 'completed requests')),
      h('div', { class: 'card kpi' },
        h('div', { class: 'kpi-ico', style: { background: 'var(--brand-soft)', color: 'var(--brand)' } }, icon('activity')),
        h('span', { class: 'kpi-label' }, 'Value in queue'), h('span', { class: 'kpi-value', style: { fontSize: '1.32rem' } },
          money(rows.filter((r) => ['pending', 'confirmed', 'dispatched'].includes(r.status)).reduce((s, r) => s + r.quantity * r.unit_price, 0))),
        h('span', { class: 'kpi-meta' }, 'at catalogue prices'))
    ));

    wrap.appendChild(rows.length ? h('div', { class: 'card' },
      h('div', { class: 'card-head' },
        h('div', null, h('h2', null, 'Orders'), h('p', { class: 'small muted' }, `${rows.length} record${rows.length === 1 ? '' : 's'}`)),
        h('select', {
          class: 'select', style: { width: 'auto' },
          onchange: (e) => { filterStatus = e.target.value; paint(); }
        },
          h('option', { value: 'all' }, 'All statuses'),
          STATUSES.map((s) => h('option', { value: s, selected: filterStatus === s }, `${A.cap(s)} (${counts[s]})`))
        )
      ),
      bodyEl = h('div', { id: 'orders-body' })
    ) : h('div', { class: 'card' }, emptyState({
      iconName: 'box', title: isResident() ? 'No requests yet' : 'No orders in the queue',
      message: isResident()
        ? 'When supply is interrupted or you need a test kit, create a request and the committee will respond.'
        : 'Resident requests will appear here as they come in.',
      action: h('button', { class: 'btn btn-sm', onclick: () => editModal(null) }, isResident() ? 'New request' : 'Create order')
    })));

    paint();
    return wrap;
  }

  let filterStatus = 'all';

  function filtered() {
    return rows.filter((r) => filterStatus === 'all' || r.status === filterStatus);
  }

  function paint() {
    const host = bodyEl;
    if (!host) return;
    A.clear(host);
    const data = filtered();
    if (!data.length) {
      host.appendChild(emptyState({ iconName: 'filter', title: 'Nothing in this column', message: 'Try a different status filter.' }));
      return;
    }
    host.appendChild(h('div', { class: 'table-wrap' },
      h('table', { class: 'data' },
        h('thead', null, h('tr', null,
          h('th', null, 'Ref'), h('th', null, 'Item'), isResident() ? null : h('th', null, 'Requested by'),
          h('th', { class: 'hide-sm' }, 'Qty'), h('th', null, 'Total'), h('th', { class: 'hide-sm' }, 'Window'), h('th', null, 'Status'), h('th', null, '')
        )),
        h('tbody', null, data.map((o) => h('tr', null,
          h('td', null, h('span', { class: 'mono' }, o.ref), h('div', { class: 'tiny faint' }, fmtDate(o.created_at))),
          h('td', null,
            h('div', { class: 'small', style: { fontWeight: '550' } }, o.item),
            o.notes ? h('div', { class: 'tiny faint', style: { maxWidth: '230px' } }, o.notes) : null),
          isResident() ? null : h('td', null,
            h('div', { class: 'small' }, o.user_name || '—'),
            h('div', { class: 'tiny faint' }, o.zone_name || 'Unassigned')),
          h('td', { class: 'hide-sm' }, h('span', { class: 'small' }, String(o.quantity))),
          h('td', null, h('span', { class: 'small nowrap' }, money(o.quantity * o.unit_price))),
          h('td', { class: 'hide-sm' }, h('span', { class: 'small muted' }, o.delivery_window || '—')),
          h('td', null,
            canManage()
              ? h('select', {
                class: 'select', style: { width: 'auto', padding: '4px 8px', fontSize: '.79rem' },
                onchange: (e) => setStatus(o, e.target.value, e.currentTarget)
              }, STATUSES.map((s) => h('option', { value: s, selected: o.status === s }, A.cap(s))))
              : statusPill(o.status)
          ),
          h('td', null, h('div', { class: 'td-actions' },
            h('button', {
              class: 'btn btn-quiet btn-icon', title: 'Edit',
              onclick: () => editModal(o),
              disabled: isResident() && o.status !== 'pending'
            }, icon('edit')),
            h('button', {
              class: 'btn btn-quiet btn-icon', title: 'Delete', style: { color: 'var(--red)' },
              onclick: () => remove(o)
            }, icon('trash')),
            isResident() && o.status === 'pending'
              ? h('button', { class: 'btn btn-quiet btn-sm', onclick: (e) => setStatus(o, 'cancelled', e.currentTarget) }, 'Cancel')
              : null
          ))
        )))
      )
    ));
  }

  async function setStatus(o, status, el) {
    const prev = o.status;
    o.status = status; // optimistic
    try {
      await A.api(`/orders/${o.id}`, { method: 'PATCH', body: { status } });
      A.toast(`${o.ref} → ${status}`, 'ok', 2000);
      paint();
    } catch {
      o.status = prev;
      paint();
    }
  }

  function editModal(o) {
    const item = h('select', { class: 'select', required: true },
      h('option', { value: '' }, 'Choose an item…'),
      CATALOGUE.map((c) => h('option', { value: c.item, selected: o && o.item === c.item }, `${c.item} — ${money(c.price)}`)));
    const qty = h('input', { class: 'input', type: 'number', min: '1', value: o ? o.quantity : 1, required: true });
    const price = h('input', { class: 'input', type: 'number', min: '0', value: o ? o.unit_price : (CATALOGUE[0] ? CATALOGUE[0].price : 0) });
    const windowSel = h('select', { class: 'select' },
      ['Weekday mornings (08:00 – 12:00)', 'Weekday afternoons (13:00 – 17:00)', 'Saturday morning (08:00 – 12:00)']
        .map((w) => h('option', { value: w, selected: o && o.delivery_window === w }, w)));
    const zone = h('select', { class: 'select' }, h('option', { value: '' }, 'My zone'),
      zones.map((z) => h('option', { value: String(z.id), selected: o && o.zone_id === z.id }, z.name)));
    const phone = h('input', { class: 'input', value: o ? o.contact_phone || A.App.user.phone || '' : A.App.user.phone || '', placeholder: '+254 7xx xxx xxx' });
    const notes = h('textarea', { class: 'textarea', placeholder: 'Anything the delivery team should know?' }, o ? o.notes || '' : '');

    item.addEventListener('change', () => {
      const found = CATALOGUE.find((c) => c.item === item.value);
      if (found) price.value = found.price;
    });

    A.openModal({
      title: o ? `Edit ${o.ref}` : isResident() ? 'New water request' : 'Create an order',
      subtitle: o ? `Raised ${fmtDate(o.created_at)}` : 'The committee confirms requests within one working day.',
      submitLabel: o ? 'Save changes' : 'Submit request',
      body: () => frag(
        h('div', { class: 'field' }, h('label', null, 'Item'), item),
        h('div', { class: 'grid-2' },
          h('div', { class: 'field' }, h('label', null, 'Quantity'), qty),
          h('div', { class: 'field' }, h('label', null, 'Unit price (KES)'), price)
        ),
        h('div', { class: 'field' }, h('label', null, 'Preferred window'), windowSel),
        h('div', { class: 'field' }, h('label', null, 'Zone'), zone),
        h('div', { class: 'field' }, h('label', null, 'Contact phone'), phone),
        h('div', { class: 'field' }, h('label', null, 'Notes'), notes)
      ),
      onSubmit: async () => {
        const body = {
          item: item.value, quantity: Number(qty.value) || 1, unit_price: Number(price.value) || 0,
          delivery_window: windowSel.value, zone_id: zone.value || null,
          contact_phone: phone.value || null, notes: notes.value || null
        };
        if (o) {
          await A.api(`/orders/${o.id}`, { method: 'PATCH', body });
          A.toast('Order updated', 'ok');
        } else {
          await A.api('/orders', { method: 'POST', body });
          A.toast('Request submitted', 'ok');
        }
        A.router();
        return true;
      }
    });
  }

  async function remove(o) {
    const ok = await A.confirmDialog({ title: 'Delete order?', message: `${o.ref} — ${o.item}. This cannot be undone.`, confirmLabel: 'Delete' });
    if (!ok) return;
    rows = rows.filter((r) => r.id !== o.id);
    paint();
    try {
      await A.api(`/orders/${o.id}`, { method: 'DELETE' });
      A.toast('Order deleted', 'ok');
    } catch { A.router(); }
  }

  A.App.pages.orders = { title: 'Water orders', crumb: 'Operations', render };
})();
