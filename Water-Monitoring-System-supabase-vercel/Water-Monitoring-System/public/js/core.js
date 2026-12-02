/* ============================================================
   AquaSentinel — core: DOM helpers, API client, icons, shell, router
   ============================================================ */
'use strict';

const App = {
  user: null,
  zone: null,
  thresholds: null,
  site: null,
  pages: {},
  navBadges: { alerts: 0 },
  cache: {},
  sidebarOpen: false
};

/* ------------------------------------------------------------------ DOM */
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) {
    kids.unshift(attrs);
    attrs = null;
  }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class' || k === 'className') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  appendKids(el, kids);
  return el;
}

function appendKids(el, kids) {
  for (const kid of kids) {
    if (kid === null || kid === undefined || kid === false || kid === true) continue;
    if (Array.isArray(kid)) appendKids(el, kid);
    else if (kid instanceof Node) el.appendChild(kid);
    else el.appendChild(document.createTextNode(String(kid)));
  }
}
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const frag = (...kids) => { const f = document.createDocumentFragment(); appendKids(f, kids); return f; };
const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };

/* ---------------------------------------------------------------- icons */
const ICON_PATHS = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><rect x="14" y="14" width="7" height="7" rx="1.6"/>',
  waves: '<path d="M2 7c1.7 0 1.7 1.6 3.4 1.6S7.1 7 8.8 7s1.7 1.6 3.4 1.6S13.9 7 15.6 7s1.7 1.6 3.4 1.6"/><path d="M2 13c1.7 0 1.7 1.6 3.4 1.6S7.1 13 8.8 13s1.7 1.6 3.4 1.6S13.9 13 15.6 13s1.7 1.6 3.4 1.6"/><path d="M2 19c1.7 0 1.7 1.6 3.4 1.6S7.1 19 8.8 19s1.7 1.6 3.4 1.6S13.9 19 15.6 19s1.7 1.6 3.4 1.6"/>',
  droplet: '<path d="M12 2.7c3.2 3.7 6 6.9 6 10.1a6 6 0 0 1-12 0c0-3.2 2.8-6.4 6-10.1Z"/>',
  cpu: '<rect x="4" y="4" width="16" height="16" rx="2.4"/><rect x="8.5" y="8.5" width="7" height="7" rx="1.2"/><path d="M8 2v2M16 2v2M8 20v2M16 20v2M2 8h2M2 16h2M20 8h2M20 16h2"/>',
  map: '<path d="M12 21s7-5.7 7-11a7 7 0 1 0-14 0c0 5.3 7 11 7 11Z"/><circle cx="12" cy="10" r="2.6"/>',
  valve: '<circle cx="12" cy="12" r="3"/><path d="M12 5V3M12 21v-2M5 12H3M21 12h-2"/><path d="M6.5 6.5 4 4M17.5 17.5 20 20M17.5 6.5 20 4M6.5 17.5 4 20"/>',
  bell: '<path d="M18 8a6 6 0 1 0-12 0c0 6-2.5 7-2.5 7h17S18 14 18 8Z"/><path d="M10.5 20a2 2 0 0 0 3 0"/>',
  alert: '<path d="M10.3 3.6 1.9 18a2 2 0 0 0 1.7 3h16.8a2 2 0 0 0 1.7-3L13.7 3.6a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
  box: '<path d="M21 8.5v7a2 2 0 0 1-1 1.7l-7 4a2 2 0 0 1-2 0l-7-4a2 2 0 0 1-1-1.7v-7a2 2 0 0 1 1-1.7l7-4a2 2 0 0 1 2 0l7 4a2 2 0 0 1 1 1.7Z"/><path d="m3.3 7.5 8.7 5 8.7-5M12 21.5v-9"/>',
  users: '<path d="M16 20v-1.6a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4V20"/><circle cx="9" cy="7.5" r="3.5"/><path d="M22 20v-1.6a4 4 0 0 0-3-3.87M16.5 4.1a3.5 3.5 0 0 1 0 6.8"/>',
  settings: '<path d="M4 20v-6M4 10V4M12 20v-9M12 7V4M20 20v-4M20 12V4"/><circle cx="4" cy="12" r="2"/><circle cx="12" cy="9" r="2"/><circle cx="20" cy="14" r="2"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 3v6h-6"/>',
  check: '<path d="m20 6-11 11-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  download: '<path d="M12 3v12M7 11l5 5 5-5"/><path d="M3 21h18"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/>',
  activity: '<path d="m3 12 3.5 0 2.5-7 4 14 2.5-7H21"/>',
  thermometer: '<path d="M14 14.8V4.5a2.5 2.5 0 0 0-5 0v10.3a4.5 4.5 0 1 0 5 0Z"/>',
  shield: '<path d="M12 22s8-3.6 8-10V5.5L12 2 4 5.5V12c0 6.4 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  filter: '<path d="M3 5h18l-7 8v6l-4 2v-8Z"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m11 12 9-9 3 3-2 2 2 2-3.5 3.5-2-2-1.5 1.5"/>',
  power: '<path d="M18.4 6.6a9 9 0 1 1-12.8 0"/><path d="M12 2v9"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.5h13l3.5 6.5V18a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6l3.5-6.5Z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  gauge: '<path d="M12 21a9 9 0 1 1 9-9"/><path d="M12 12l4-4"/><circle cx="12" cy="12" r="1.6"/>',
  wifi: '<path d="M2.5 8.5a15 15 0 0 1 19 0M5.5 12a11 11 0 0 1 13 0M8.8 15.4a6.5 6.5 0 0 1 6.4 0"/><circle cx="12" cy="19" r="1.2"/>',
  wrench: '<path d="M14.7 6.3a4.5 4.5 0 1 0 5.6 5.6L21 21l-2 2-9.1-9.1a4.5 4.5 0 0 1-5.6-5.6L7 6.3 4.3 9 2 6.7 4.7 4 7.4 6.7l1.3-1.3Z"/>',
  layers: '<path d="m12 2 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 17l9 5 9-5"/>'
};

function icon(name, cls = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.7');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('style', 'flex:0 0 auto');
  if (cls) svg.setAttribute('class', cls);
  svg.innerHTML = ICON_PATHS[name] || ICON_PATHS.droplet;
  return svg;
}

function logoMark(size = 40) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.setAttribute('class', 'logo');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.innerHTML = `
    <defs><linearGradient id="lg${size}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#2fd3c4"/><stop offset="100%" stop-color="#0d7f8c"/>
    </linearGradient></defs>
    <rect x="1.5" y="1.5" width="45" height="45" rx="13" fill="url(#lg${size})"/>
    <path d="M24 10c5.4 6.2 9.6 10.8 9.6 15.6a9.6 9.6 0 0 1-19.2 0C14.4 20.8 18.6 16.2 24 10Z" fill="#fff" opacity=".94"/>
    <circle cx="24" cy="27" r="3.1" fill="#0b6f7c"/>
  `;
  return svg;
}

/* ---------------------------------------------------------------- toasts */
function toastHost() {
  let host = $('.toast-host');
  if (!host) { host = h('div', { class: 'toast-host' }); document.body.appendChild(host); }
  return host;
}

function toast(message, kind = 'ok', ms = 3600) {
  const host = toastHost();
  const icoName = kind === 'err' ? 'alert' : kind === 'info' ? 'bell' : 'check';
  const el = h('div', { class: `toast ${kind}` },
    icon(icoName, 't-ico'),
    h('div', { class: 'grow' }, message)
  );
  host.appendChild(el);
  const kill = () => { el.classList.add('out'); setTimeout(() => el.remove(), 220); };
  setTimeout(kill, ms);
  el.addEventListener('click', kill);
}

/* ------------------------------------------------------------------ API */
async function api(path, { method = 'GET', body, quiet = false } = {}) {
  let res;
  try {
    res = await fetch('/api' + path, {
      method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined
    });
  } catch (e) {
    if (!quiet) toast('Cannot reach the server. Check your connection.', 'err');
    throw e;
  }
  let data = null;
  const text = await res.text();
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  if (res.status === 401) {
    // Only a failed session check should drop the user back to the login screen.
    if (App.user && path.startsWith('/auth/me')) { App.user = null; renderLogin(); }
    const err = new Error((data && data.error) || 'Not authenticated');
    err.status = 401;
    if (!quiet) toast(err.message, 'err');
    throw err;
  }
  if (!res.ok) {
    const err = new Error((data && data.error) || `Request failed (${res.status})`);
    err.status = res.status;
    if (!quiet) toast(err.message, 'err');
    throw err;
  }
  return data;
}

/* ------------------------------------------------------------ formatting */
const TZ = 'Africa/Nairobi';
function fmtTime(iso, withDate = false) {
  if (!iso) return '—';
  const d = new Date(iso);
  const opts = withDate
    ? { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ }
    : { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ };
  return d.toLocaleString('en-GB', opts).replace(',', '');
}
function fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: TZ });
}
function relTime(iso) {
  if (!iso) return 'never';
  const diff = Date.now() - new Date(iso).getTime();
  const abs = Math.abs(diff);
  const mins = Math.round(abs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} h ago`;
  const days = Math.round(hrs / 24);
  if (days < 30) return `${days} d ago`;
  return fmtDate(iso);
}
function money(n, cur = 'KES') {
  return `${cur} ${Number(n || 0).toLocaleString('en-KE')}`;
}
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
const initials = (name) => (name || '?').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();

function statusLamp(status, label) {
  const map = { green: ['green', 'Safe'], amber: ['amber', 'Caution'], red: ['red', 'Unsafe'] };
  const [cls, text] = map[status] || ['neutral', 'No data'];
  return h('span', { class: `lamp ${cls}` }, h('i', { class: 'dot' }), label || text);
}

function trafficLight(status, size = 'md') {
  const wrap = h('div', { class: 'tl', style: size === 'lg' ? { gap: '6px', padding: '7px' } : null });
  ['red', 'amber', 'green'].forEach((c) => {
    const bulb = h('i');
    if (size === 'lg') { bulb.style.width = '15px'; bulb.style.height = '15px'; }
    if (status === c) bulb.classList.add(`on-${c}`);
    wrap.appendChild(bulb);
  });
  return wrap;
}

function statusPill(status) {
  const map = {
    online: ['green', 'Online'], offline: ['red', 'Offline'], maintenance: ['amber', 'Maintenance'],
    open: ['red', 'Open'], acknowledged: ['amber', 'Acknowledged'], resolved: ['green', 'Resolved'],
    pending: ['amber', 'Pending'], confirmed: ['blue', 'Confirmed'], dispatched: ['blue', 'Dispatched'],
    delivered: ['green', 'Delivered'], cancelled: ['grey', 'Cancelled'],
    critical: ['red', 'Critical'], warning: ['amber', 'Warning'], info: ['blue', 'Info'],
    admin: ['brand', 'Admin'], operator: ['blue', 'Operator'], resident: ['grey', 'Resident'],
    open_v: ['green', 'Open'], closed: ['grey', 'Closed'], auto: ['brand', 'Auto'], manual: ['grey', 'Manual'],
    green: ['green', 'Green'], amber: ['amber', 'Amber'], red: ['red', 'Red'],
    simulator: ['grey', 'Simulated'], device: ['brand', 'Device'], manual: ['blue', 'Field sample']
  };
  const [cls, text] = map[status] || ['grey', cap(status || '—')];
  return h('span', { class: `pill ${cls}` }, text);
}

/* --------------------------------------------------------------- modals */
let modalStack = [];

function closeModal(result) {
  const top = modalStack.pop();
  if (!top) return;
  top.el.remove();
  document.body.style.overflow = modalStack.length ? 'hidden' : '';
  if (top.resolve) top.resolve(result);
}

function openModal({ title, subtitle, body, submitLabel = 'Save', onSubmit, size = '', cancelLabel = 'Cancel', hideFooter = false, danger = false }) {
  return new Promise((resolve) => {
    // The footer lives inside the <form> so the submit button works without JS plumbing.
    const form = h('form', { class: 'modal-form' });
    const bodyEl = h('div', { class: 'modal-body' });
    appendKids(bodyEl, [typeof body === 'function' ? body(form) : body]);

    const foot = hideFooter ? null : h('div', { class: 'modal-foot' },
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => closeModal(null) }, cancelLabel),
      h('button', { class: `btn ${danger ? 'btn-danger' : ''}`, type: 'submit' }, submitLabel)
    );

    form.append(bodyEl);
    if (foot) form.append(foot);

    const modal = h('div', { class: `modal ${size}` },
      h('div', { class: 'modal-head' },
        h('div', null, h('h2', null, title), subtitle ? h('p', null, subtitle) : null),
        h('button', { class: 'btn btn-quiet btn-icon', type: 'button', 'aria-label': 'Close', onclick: () => closeModal(null) }, icon('x'))
      ),
      form
    );

    const overlay = h('div', { class: 'overlay', onclick: (e) => { if (e.target === overlay) closeModal(null); } }, modal);
    overlay.style.zIndex = String(100 + modalStack.length);
    overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(null); });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!onSubmit) return closeModal({});
      const btn = foot ? foot.querySelector('button[type="submit"]') : null;
      const original = btn ? btn.textContent : '';
      if (btn) { btn.disabled = true; btn.innerHTML = ''; btn.append(h('span', { class: 'spinner' }), ' Saving…'); }
      try {
        const result = await onSubmit(form);
        if (result === false) { // validation failed; keep modal open
          if (btn) { btn.disabled = false; btn.textContent = original; }
          return;
        }
        closeModal(result === undefined ? {} : result);
      } catch (err) {
        toast(err.message || 'Something went wrong', 'err');
        if (btn) { btn.disabled = false; btn.textContent = original; }
      }
    });

    document.body.appendChild(overlay);
    document.body.style.overflow = 'hidden';
    modalStack.push({ el: overlay, resolve });
    setTimeout(() => { const first = form.querySelector('input,select,textarea'); if (first) first.focus(); }, 60);
  });
}

function confirmDialog({ title, message, confirmLabel = 'Delete', danger = true }) {
  return openModal({
    title,
    body: h('p', { class: 'muted', style: { fontSize: '.9rem' } }, message),
    submitLabel: confirmLabel,
    danger,
    size: 'narrow'
  });
}

/* ------------------------------------------------------------- fragments */
function emptyState({ iconName = 'inbox', title, message, action }) {
  return h('div', { class: 'empty' },
    h('div', { class: 'empty-art' }, icon(iconName)),
    h('h3', null, title),
    message ? h('p', null, message) : null,
    action || null
  );
}

function skeletonTable(rows = 5, cols = 4) {
  return h('div', { style: { padding: '16px 18px' } },
    Array.from({ length: rows }, () =>
      h('div', { class: 'row', style: { gap: '18px', marginBottom: '14px' } },
        Array.from({ length: cols }, (_, i) =>
          h('div', { class: `skeleton sk-line ${i === 0 ? '' : i % 2 ? 'w60' : 'w40'}`, style: { flex: i === 0 ? '2' : '1', height: '14px', marginBottom: '0' } })
        )
      )
    )
  );
}

function skeletonCards(n = 4) {
  return h('div', { class: 'kpi-grid' }, Array.from({ length: n }, () => h('div', { class: 'skeleton sk-card' })));
}

function pageLoading(label = 'Loading…') {
  return h('div', { class: 'loading-block' }, h('span', { class: 'spinner dark lg' }), label);
}

/**
 * Page intro. The sticky top bar already carries the page title, so this row
 * only shows the descriptive subtitle plus the page actions.
 */
function pageHeader({ title, subtitle, actions }) {
  return h('div', { class: 'spread page-intro', style: { marginBottom: '18px', alignItems: 'flex-start', gap: '16px' } },
    h('div', { class: 'grow' },
      subtitle ? h('p', { class: 'muted small', style: { maxWidth: '760px' } }, subtitle) : h('p', { class: 'muted small' }, title)
    ),
    actions ? h('div', { class: 'row row-wrap' }, actions) : null
  );
}

/* ------------------------------------------------------------- auth views */
function renderLogin() {
  App.user = null;
  document.body.innerHTML = '';
  document.body.append(buildAuthScreen());
}

function buildAuthScreen() {
  const emailInput = h('input', { class: 'input', type: 'email', name: 'email', placeholder: 'you@lurambi.ke', required: true, autocomplete: 'username' });
  const passInput = h('input', { class: 'input', type: 'password', name: 'password', placeholder: '••••••••', required: true, autocomplete: 'current-password' });
  const errBox = h('div', { class: 'hide', style: { background: 'var(--red-soft)', color: '#a72c2c', padding: '9px 12px', borderRadius: '9px', fontSize: '.82rem', marginBottom: '12px' } });
  const submit = h('button', { class: 'btn btn-block', type: 'submit' }, 'Sign in');

  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      errBox.classList.add('hide');
      submit.disabled = true;
      submit.innerHTML = '';
      submit.append(h('span', { class: 'spinner' }), ' Signing in…');
      try {
        const data = await api('/auth/login', { method: 'POST', body: { email: emailInput.value, password: passInput.value }, quiet: true });
        App.user = data.user;
        await boot();
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hide');
        submit.disabled = false;
        submit.textContent = 'Sign in';
      }
    }
  },
    errBox,
    h('div', { class: 'field' }, h('label', { for: 'email' }, 'Email address'), emailInput),
    h('div', { class: 'field' }, h('label', { for: 'password' }, 'Password'), passInput),
    submit
  );

  return h('div', { class: 'auth-shell' },
    h('aside', { class: 'auth-aside' },
      h('div', { class: 'auth-brand' },
        logoMark(42),
        h('div', null, h('strong', null, 'AquaSentinel'), h('span', null, 'Lurambi Estate · Water Safety'))
      ),
      h('div', { class: 'auth-hero' },
        h('h2', null, 'Know before you drink.'),
        h('p', null, 'Every standpipe, tank and riser in Lurambi reports turbidity, TDS and pH to one dashboard — and a traffic light on the chamber tells residents the result at a glance.'),
        h('div', { class: 'auth-lights' },
          h('div', { class: 'auth-light' }, h('i', { class: 'dot', style: { background: '#31e07c', boxShadow: '0 0 12px #31e07c' } }), h('b', null, 'Green'), h('small', null, 'Within WHO limits')),
          h('div', { class: 'auth-light' }, h('i', { class: 'dot', style: { background: '#ffc93c', boxShadow: '0 0 12px #ffc93c' } }), h('b', null, 'Amber'), h('small', null, 'Boil / investigate')),
          h('div', { class: 'auth-light' }, h('i', { class: 'dot', style: { background: '#ff5a5a', boxShadow: '0 0 12px #ff5a5a' } }), h('b', null, 'Red'), h('small', null, 'Valve auto-closes'))
        )
      ),
      h('div', { class: 'auth-foot' },
        h('span', null, 'ESP32 + turbidity / TDS / pH'),
        h('span', null, 'PVC chamber & actuated valves'),
        h('span', null, 'WHO GDWQ 4th ed.')
      )
    ),
    h('main', { class: 'auth-main' },
      h('div', { class: 'auth-card' },
        h('h1', null, 'Sign in'),
        h('p', { class: 'sub' }, 'Water committee, field technicians and residents use the same account system.'),
        form,
        h('p', { class: 'tiny faint', style: { marginTop: '16px' } }, 'Accounts are issued by the Lurambi Water Committee. Contact an administrator if you need access.')
      )
    )
  );
}

/* ----------------------------------------------------------------- shell */
const NAV = [
  { group: 'Monitoring', items: [
    { id: 'overview', label: 'Overview', icon: 'grid' },
    { id: 'readings', label: 'Live readings', icon: 'activity' },
    { id: 'devices', label: 'Sensor nodes', icon: 'cpu' },
    { id: 'zones', label: 'Zones', icon: 'map' },
    { id: 'valves', label: 'Valves', icon: 'valve' }
  ] },
  { group: 'Operations', items: [
    { id: 'alerts', label: 'Alerts', icon: 'bell', badge: 'alerts' },
    { id: 'orders', label: 'Water orders', icon: 'box' }
  ] },
  { group: 'Administration', items: [
    { id: 'users', label: 'People', icon: 'users', roles: ['admin'] },
    { id: 'settings', label: 'Thresholds', icon: 'settings', roles: ['admin'] }
  ] },
  { group: 'Hardware', items: [
    { id: 'hardware', label: 'Build & wiring', icon: 'cpu' },
    { id: 'docs', label: 'API & docs', icon: 'book' }
  ] }
];

const RESIDENT_NAV = [
  { group: 'My water', items: [
    { id: 'overview', label: 'Estate status', icon: 'grid' },
    { id: 'readings', label: 'Live readings', icon: 'activity' },
    { id: 'orders', label: 'My orders', icon: 'box' },
    { id: 'hardware', label: 'Build & wiring', icon: 'cpu' },
    { id: 'docs', label: 'API & docs', icon: 'book' }
  ] }
];

function navFor(role) {
  if (role === 'resident') return RESIDENT_NAV;
  return NAV.map((g) => ({ ...g, items: g.items.filter((i) => !i.roles || i.roles.includes(role)) }))
    .filter((g) => g.items.length);
}

function buildShell() {
  document.body.innerHTML = '';
  const sidebar = h('aside', { class: 'sidebar', id: 'sidebar' });
  const content = h('main', { class: 'content', id: 'page' });
  const crumb = h('div', { class: 'crumb', id: 'crumb' }, 'Monitoring');
  const title = h('h1', { id: 'page-title' }, 'Overview');
  const topRight = h('div', { class: 'row', id: 'top-actions' });

  const topbar = h('header', { class: 'topbar' },
    h('button', { class: 'btn btn-ghost btn-icon menu-btn', 'aria-label': 'Menu', onclick: () => toggleSidebar() }, icon('layers')),
    h('div', { class: 'grow' }, crumb, title),
    topRight
  );

  document.body.append(h('div', { class: 'shell' }, sidebar, h('div', { class: 'main' }, topbar, content)));
  document.body.append(h('div', { class: 'toast-host' }));
  buildSidebar(sidebar);
  return { sidebar, content, title, crumb, topRight };
}

function toggleSidebar(force) {
  const sb = $('#sidebar');
  if (!sb) return;
  const open = force === undefined ? !sb.classList.contains('open') : force;
  sb.classList.toggle('open', open);
  let scrim = $('.scrim');
  if (open) {
    if (!scrim) { scrim = h('div', { class: 'scrim', onclick: () => toggleSidebar(false) }); document.body.appendChild(scrim); }
  } else if (scrim) scrim.remove();
}

function buildSidebar(sidebar) {
  clear(sidebar);
  const nav = h('nav', { class: 'side-nav' });
  for (const group of navFor(App.user.role)) {
    nav.appendChild(h('div', { class: 'nav-label' }, group.group));
    for (const item of group.items) {
      const badge = item.badge && App.navBadges.alerts
        ? h('span', { class: 'nav-badge', dataset: { badge: item.badge } }, String(App.navBadges.alerts))
        : null;
      const btn = h('button', {
        class: 'nav-item', dataset: { nav: item.id },
        onclick: () => { location.hash = `#/${item.id}`; toggleSidebar(false); }
      }, icon(item.icon), h('span', null, item.label), badge);
      nav.appendChild(btn);
    }
  }

  sidebar.append(
    h('div', { class: 'sidebar-brand' },
      logoMark(34),
      h('div', null, h('b', null, 'AquaSentinel'), h('span', null, 'Lurambi Estate'))
    ),
    nav,
    h('div', { class: 'sidebar-foot' },
      h('div', { class: 'user-chip' },
        h('div', { class: 'avatar' }, initials(App.user.name)),
        h('div', { class: 'grow', style: { minWidth: 0 } },
          h('b', { class: 'truncate' }, App.user.name),
          h('small', null, App.user.role)
        ),
        h('button', {
          class: 'btn btn-quiet btn-icon', title: 'Account', 'aria-label': 'Account',
          onclick: () => { location.hash = '#/profile'; toggleSidebar(false); },
          style: { color: '#8fbcc6' }
        }, icon('user'))
      ),
      h('button', {
        class: 'nav-item', style: { marginTop: '6px' },
        onclick: async () => {
          await api('/auth/logout', { method: 'POST', quiet: true }).catch(() => {});
          App.user = null;
          renderLogin();
        }
      }, icon('logout'), h('span', null, 'Sign out'))
    )
  );
}

function highlightNav(pageId) {
  $$('.nav-item[data-nav]').forEach((b) => b.classList.toggle('active', b.dataset.nav === pageId));
}

function updateAlertBadge(count) {
  App.navBadges.alerts = count || 0;
  const btn = $('.nav-item[data-nav="alerts"]');
  if (!btn) return;
  let badge = btn.querySelector('.nav-badge');
  if (!count) { if (badge) badge.remove(); return; }
  if (!badge) { badge = h('span', { class: 'nav-badge' }); btn.appendChild(badge); }
  badge.textContent = String(count);
}

/* ---------------------------------------------------------------- router */
const ROUTES = ['overview', 'readings', 'devices', 'zones', 'valves', 'alerts', 'orders', 'users', 'settings', 'hardware', 'docs', 'profile'];

function parseHash() {
  const raw = (location.hash || '#/overview').replace(/^#\/?/, '');
  const [page, ...rest] = raw.split('/');
  return { page: ROUTES.includes(page) ? page : 'overview', param: rest.join('/') || null };
}

async function router() {
  if (!App.user) return;
  const { page, param } = parseHash();
  const allowed = navFor(App.user.role).flatMap((g) => g.items.map((i) => i.id)).concat(['profile']);
  const target = allowed.includes(page) ? page : 'overview';
  const def = App.pages[target];
  const { content, title, crumb } = {
    content: $('#page'), title: $('#page-title'), crumb: $('#crumb')
  };
  if (!content) return;

  if (def) {
    title.textContent = def.title || cap(target);
    crumb.textContent = def.crumb || 'Monitoring';
    document.title = `${def.title || cap(target)} · AquaSentinel Lurambi`;
  }
  highlightNav(target);
  $('#top-actions') && clear($('#top-actions'));
  clear(content);
  content.appendChild(pageLoading());
  try {
    const node = await def.render(param);
    clear(content);
    content.appendChild(node);
    if (def.after) def.after(content);
  } catch (err) {
    clear(content);
    content.appendChild(h('div', { class: 'card' }, emptyState({
      iconName: 'alert', title: 'Could not load this page', message: err.message || 'Unexpected error.',
      action: h('button', { class: 'btn btn-ghost btn-sm', onclick: () => router() }, 'Retry')
    })));
  }
  window.scrollTo({ top: 0 });
}

/* ------------------------------------------------------------------ boot */
async function boot() {
  try {
    const me = await api('/auth/me', { quiet: true });
    App.user = me.user;
    App.zone = me.zone;
  } catch {
    renderLogin();
    return;
  }
  const [settings, dash] = await Promise.all([
    api('/settings', { quiet: true }).catch(() => null),
    api('/dashboard', { quiet: true }).catch(() => null)
  ]);
  if (settings) { App.thresholds = settings.thresholds; App.site = settings.site; }
  if (dash) { App.site = dash.site || App.site; App.thresholds = dash.thresholds || App.thresholds; updateAlertBadge(dash.stats.open_alerts); }
  const shell = buildShell();
  window.addEventListener('hashchange', router);
  if (!location.hash) location.hash = '#/overview';
  await router();
  // poll the badge every 30s so the sidebar stays truthful
  setInterval(async () => {
    try {
      const d = await api('/dashboard', { quiet: true });
      updateAlertBadge(d.stats.open_alerts);
    } catch { /* ignore */ }
  }, 30000);
}

function start() {
  boot().catch((e) => { console.error(e); renderLogin(); });
}
if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', start);
else start();

/* expose for page modules */
window.Aqua = { App, h, frag, clear, $, $$, api, toast, icon, logoMark, fmtTime, fmtDate, relTime, money, cap,
  initials, statusLamp, statusPill, trafficLight, emptyState, skeletonTable, skeletonCards, pageLoading,
  pageHeader, openModal, closeModal, confirmDialog, router, buildSidebar, toggleSidebar, updateAlertBadge, TZ };
