/* ============================================================
   Page: My account (all roles)
   ============================================================ */
'use strict';
(function () {
  const A = window.Aqua;
  const { h, icon, initials, fmtDate, statusPill } = A;

  async function render() {
    const wrap = h('div', { class: 'stack' });
    const me = await A.api('/auth/me');
    const u = me.user;

    wrap.appendChild(A.pageHeader({ title: 'My account', subtitle: 'Update your details or change your password.' }));

    const name = h('input', { class: 'input', value: u.name });
    const phone = h('input', { class: 'input', value: u.phone || '', placeholder: '+254 7xx xxx xxx' });
    const unit = h('input', { class: 'input', value: u.unit || '', placeholder: 'House 42 / Flat B-12' });
    const cur = h('input', { class: 'input', type: 'password', placeholder: 'Current password' });
    const next = h('input', { class: 'input', type: 'password', placeholder: 'New password (min 8 characters)' });

    wrap.appendChild(h('div', { class: 'row row-wrap', style: { alignItems: 'flex-start', gap: '16px' } },
      h('div', { class: 'card grow', style: { flex: '2 1 460px', minWidth: '300px' } },
        h('div', { class: 'card-head' }, h('div', null, h('h2', null, 'Profile'))),
        h('div', { class: 'card-body' },
          h('div', { class: 'field' }, h('label', null, 'Full name'), name),
          h('div', { class: 'grid-2' },
            h('div', { class: 'field' }, h('label', null, 'Phone'), phone),
            h('div', { class: 'field' }, h('label', null, 'Unit / house'), unit)
          ),
          h('div', { class: 'field' }, h('label', null, 'Email'), h('input', { class: 'input', value: u.email, disabled: true }),
            h('span', { class: 'hint' }, 'Ask an administrator to change your email address.')),
          h('button', { class: 'btn', onclick: async (e) => {
            const btn = e.currentTarget;
            btn.disabled = true; btn.innerHTML = ''; btn.append(h('span', { class: 'spinner' }), ' Saving…');
            try {
              const res = await A.api('/auth/profile', { method: 'PATCH', body: { name: name.value, phone: phone.value, unit: unit.value } });
              A.App.user = { ...A.App.user, ...res.user };
              A.buildSidebar(document.getElementById('sidebar'));
              A.toast('Profile saved', 'ok');
            } finally { btn.disabled = false; btn.textContent = 'Save profile'; }
          } }, 'Save profile')
        )
      ),
      h('div', { class: 'stack', style: { flex: '1 1 300px', minWidth: '280px' } },
        h('div', { class: 'card' }, h('div', { class: 'card-body' },
          h('div', { class: 'row', style: { gap: '12px', marginBottom: '12px' } },
            h('div', { class: 'avatar', style: { width: '44px', height: '44px', flex: '0 0 44px', fontSize: '.95rem' } }, initials(u.name)),
            h('div', null, h('div', { style: { fontWeight: '620' } }, u.name), h('div', { class: 'tiny faint' }, u.email))),
          h('div', { class: 'row row-wrap', style: { gap: '6px' } },
            statusPill(u.role),
            me.zone ? h('span', { class: 'pill grey' }, me.zone.name) : h('span', { class: 'pill grey' }, 'No zone'),
            h('span', { class: 'pill grey' }, `joined ${fmtDate(u.created_at)}`))
        )),
        h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('div', null, h('h2', null, 'Change password'))),
          h('div', { class: 'card-body' },
            h('div', { class: 'field' }, h('label', null, 'Current password'), cur),
            h('div', { class: 'field' }, h('label', null, 'New password'), next),
            h('button', { class: 'btn btn-ghost btn-block', onclick: async (e) => {
              if (!next.value) return A.toast('Enter a new password first', 'err');
              const btn = e.currentTarget;
              btn.disabled = true;
              try {
                await A.api('/auth/profile', { method: 'PATCH', body: { password: next.value, current_password: cur.value } });
                cur.value = ''; next.value = '';
                A.toast('Password changed', 'ok');
              } catch { /* toast already shown */ } finally { btn.disabled = false; }
            } }, 'Update password')
          ))
      )
    ));

    return wrap;
  }

  A.App.pages.profile = { title: 'My account', crumb: 'Account', render };
})();
