/* ============================================================
   Page: People — admin-only user management (CRUD)
   ============================================================ */
'use strict';
(function () {
  const A = window.Aqua;
  const { h, icon, fmtDate, statusPill, emptyState, initials } = A;

  let rows = [], zones = [], search = '', roleFilter = '', listEl = null, countEl = null;

  async function render() {
    const wrap = h('div', { class: 'stack' });
    const [u, z] = await Promise.all([A.api('/users'), A.api('/zones')]);
    rows = u.users;
    zones = z.zones;

    wrap.appendChild(A.pageHeader({
      title: 'People',
      subtitle: 'Administrators manage the estate, operators run the network and residents see the safety status of their own zone.',
      actions: [h('button', { class: 'btn', onclick: () => editModal(null) }, icon('plus'), 'Invite person')]
    }));

    wrap.appendChild(h('div', { class: 'card' }, h('div', { class: 'card-body', style: { display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'flex-end' } },
      h('div', { class: 'field', style: { marginBottom: 0, flex: '1 1 230px' } },
        h('label', null, 'Search'),
        h('input', { class: 'input', placeholder: 'Name, email or unit…', value: search, oninput: (e) => { search = e.target.value; paint(); } })),
      h('div', { class: 'field', style: { marginBottom: 0, minWidth: '160px' } },
        h('label', null, 'Role'),
        h('select', { class: 'select', onchange: (e) => { roleFilter = e.target.value; paint(); } },
          h('option', { value: '' }, 'All roles'),
          ['admin', 'operator', 'resident'].map((r) => h('option', { value: r, selected: roleFilter === r }, A.cap(r))))),
      h('div', { class: 'grow' }),
      h('span', { class: 'small muted', id: 'u-count' })
    )));

    countEl = wrap.querySelector('#u-count');
    listEl = h('div', { class: 'card', id: 'people' });
    wrap.appendChild(listEl);
    paint();
    return wrap;
  }

  function filtered() {
    const q = search.trim().toLowerCase();
    return rows.filter((u) => {
      if (roleFilter && u.role !== roleFilter) return false;
      if (!q) return true;
      return `${u.name} ${u.email} ${u.unit || ''} ${u.zone_name || ''}`.toLowerCase().includes(q);
    });
  }

  function paint() {
    const host = listEl;
    if (!host) return;
    A.clear(host);
    const data = filtered();
    if (countEl) countEl.textContent = `${data.length} of ${rows.length} people`;

    if (!rows.length) {
      host.appendChild(emptyState({ iconName: 'users', title: 'No accounts yet', message: 'Invite the first person to the platform.',
        action: h('button', { class: 'btn btn-sm', onclick: () => editModal(null) }, 'Invite person') }));
      return;
    }
    if (!data.length) {
      host.appendChild(emptyState({ iconName: 'search', title: 'No matches', message: 'Adjust the search or role filter.' }));
      return;
    }

    host.appendChild(h('div', { class: 'table-wrap' },
      h('table', { class: 'data' },
        h('thead', null, h('tr', null,
          h('th', null, 'Person'), h('th', null, 'Role'), h('th', null, 'Zone / unit'),
          h('th', null, 'Contact'), h('th', null, 'Joined'), h('th', null, 'Status'), h('th', null, '')
        )),
        h('tbody', null, data.map((u) => h('tr', null,
          h('td', null, h('div', { class: 'row', style: { gap: '10px' } },
            h('div', { class: 'avatar' }, initials(u.name)),
            h('div', null,
              h('div', { style: { fontWeight: '570' } }, u.name, u.id === A.App.user.id ? h('span', { class: 'pill brand', style: { marginLeft: '6px' } }, 'you') : null),
              h('div', { class: 'tiny faint' }, u.email)))),
          h('td', null, statusPill(u.role)),
          h('td', null, h('div', { class: 'small' }, u.zone_name || '—'), h('div', { class: 'tiny faint' }, u.unit || '')),
          h('td', null, h('span', { class: 'small muted' }, u.phone || '—')),
          h('td', null, h('span', { class: 'small muted' }, fmtDate(u.created_at))),
          h('td', null, u.active ? h('span', { class: 'pill green' }, 'Active') : h('span', { class: 'pill grey' }, 'Suspended')),
          h('td', null, h('div', { class: 'td-actions' },
            h('button', { class: 'btn btn-quiet btn-sm', onclick: () => toggleActive(u) }, u.active ? 'Suspend' : 'Activate'),
            h('button', { class: 'btn btn-quiet btn-icon', title: 'Edit', onclick: () => editModal(u) }, icon('edit')),
            u.id === A.App.user.id ? null : h('button', { class: 'btn btn-quiet btn-icon', title: 'Delete', style: { color: 'var(--red)' }, onclick: () => remove(u) }, icon('trash'))
          ))
        )))
      )
    ));
  }

  function editModal(u) {
    const name = h('input', { class: 'input', value: u ? u.name : '', required: true, placeholder: 'Full name' });
    const email = h('input', { class: 'input', type: 'email', value: u ? u.email : '', required: true, placeholder: 'name@lurambi.ke' });
    const role = h('select', { class: 'select' }, ['resident', 'operator', 'admin'].map((r) => h('option', { value: r, selected: (u ? u.role : 'resident') === r }, A.cap(r))));
    const zone = h('select', { class: 'select' }, h('option', { value: '' }, 'No zone'),
      zones.map((z) => h('option', { value: String(z.id), selected: u && u.zone_id === z.id }, z.name)));
    const unit = h('input', { class: 'input', value: u ? u.unit || '' : '', placeholder: 'House 42 / Flat B-12' });
    const phone = h('input', { class: 'input', value: u ? u.phone || '' : '', placeholder: '+254 7xx xxx xxx' });
    const pass = h('input', { class: 'input', type: 'password', placeholder: u ? 'Leave blank to keep current' : 'At least 8 characters', required: !u });
    const active = h('input', { type: 'checkbox', checked: u ? !!u.active : true });

    A.openModal({
      title: u ? 'Edit person' : 'Invite a person',
      subtitle: u ? u.email : 'They can sign in immediately with the password you set.',
      submitLabel: u ? 'Save changes' : 'Create account',
      body: () => frag(
        h('div', { class: 'grid-2' },
          h('div', { class: 'field' }, h('label', null, 'Full name'), name),
          h('div', { class: 'field' }, h('label', null, 'Email'), email)
        ),
        h('div', { class: 'grid-2' },
          h('div', { class: 'field' }, h('label', null, 'Role'), role),
          h('div', { class: 'field' }, h('label', null, 'Zone'), zone)
        ),
        h('div', { class: 'grid-2' },
          h('div', { class: 'field' }, h('label', null, 'Unit / house'), unit),
          h('div', { class: 'field' }, h('label', null, 'Phone'), phone)
        ),
        h('div', { class: 'field' }, h('label', null, u ? 'Reset password' : 'Password'), pass),
        h('div', { class: 'field' }, h('label', { class: 'check' }, active, 'Account is active'))
      ),
      onSubmit: async () => {
        const body = {
          name: name.value.trim(), email: email.value.trim(), role: role.value,
          zone_id: zone.value || null, unit: unit.value || null, phone: phone.value || null,
          active: active.checked
        };
        if (pass.value) body.password = pass.value;
        if (u) {
          const res = await A.api(`/users/${u.id}`, { method: 'PATCH', body });
          const i = rows.findIndex((r) => r.id === u.id);
          rows[i] = { ...rows[i], ...res.user };
          A.toast('Person updated', 'ok');
        } else {
          const res = await A.api('/users', { method: 'POST', body });
          rows.push({ ...res.user });
          A.toast('Account created', 'ok');
        }
        paint();
        return true;
      }
    });
  }

  async function toggleActive(u) {
    const next = !u.active;
    u.active = next ? 1 : 0; // optimistic
    paint();
    try {
      await A.api(`/users/${u.id}`, { method: 'PATCH', body: { active: next } });
      A.toast(`${u.name} ${next ? 'reactivated' : 'suspended'}`, 'ok', 2200);
    } catch {
      u.active = next ? 0 : 1;
      paint();
    }
  }

  async function remove(u) {
    const ok = await A.confirmDialog({
      title: 'Delete person?',
      message: `${u.name} (${u.email}) will lose access immediately. Their past orders stay on record.`,
      confirmLabel: 'Delete account'
    });
    if (!ok) return;
    rows = rows.filter((r) => r.id !== u.id);
    paint();
    try {
      await A.api(`/users/${u.id}`, { method: 'DELETE' });
      A.toast('Account deleted', 'ok');
    } catch { A.router(); }
  }

  A.App.pages.users = { title: 'People', crumb: 'Administration', render };
})();
