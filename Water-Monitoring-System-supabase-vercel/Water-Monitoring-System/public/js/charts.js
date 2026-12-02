/* ============================================================
   AquaSentinel — tiny dependency-free SVG chart helpers
   ============================================================ */
'use strict';
(function () {
  const { h } = window.Aqua;
  const NS = 'http://www.w3.org/2000/svg';
  const s = (tag, attrs = {}) => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) el.setAttribute(k, String(v));
    return el;
  };

  /**
   * Banded line/area chart for one water parameter.
   * points: [{ t, value, status }]
   * bands:  [{ from, to, color }] drawn behind the series (axis-space)
   */
  function lineChart({ points, height = 170, bands = [], color = '#0d7f8c', unit = '', valueFormat = (v) => v, yLabelCount = 4, showAxis = true, lastLabel = '' }) {
    const W = 720;
    const H = height;
    const pad = { t: 12, r: showAxis ? 40 : 10, b: showAxis ? 24 : 8, l: showAxis ? 40 : 8 };
    const innerW = W - pad.l - pad.r;
    const innerH = H - pad.t - pad.b;
    const vals = points.map((p) => p.value).filter((v) => typeof v === 'number');
    const bandVals = bands.flatMap((b) => [b.from, b.to]).filter((v) => Number.isFinite(v));
    let min = Math.min(...vals, ...bandVals);
    let max = Math.max(...vals, ...bandVals);
    if (!Number.isFinite(min) || !Number.isFinite(max)) { min = 0; max = 1; }
    if (max - min < 1e-6) { max += 1; min -= 1; }
    const padY = (max - min) * 0.12;
    min -= padY; max += padY;

    const x = (i) => pad.l + (points.length <= 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
    const y = (v) => pad.t + innerH - ((v - min) / (max - min)) * innerH;

    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', height: H, style: 'width:100%' });

    // horizontal grid + y labels
    for (let i = 0; i <= yLabelCount; i += 1) {
      const v = min + ((max - min) * i) / yLabelCount;
      const yy = y(v);
      svg.appendChild(s('line', { x1: pad.l, x2: W - pad.r, y1: yy, y2: yy, stroke: '#eef3f7', 'stroke-width': 1 }));
      if (showAxis) {
        const label = s('text', { x: pad.l - 8, y: yy + 3.5, 'text-anchor': 'end', fill: '#93a5b3', 'font-size': '10', 'font-family': 'inherit' });
        label.textContent = valueFormat(Math.round(v * 100) / 100);
        svg.appendChild(label);
      }
    }

    // threshold bands
    bands.forEach((b) => {
      const y1 = y(Math.min(max, Math.max(min, b.to)));
      const y2 = y(Math.min(max, Math.max(min, b.from)));
      svg.appendChild(s('rect', {
        x: pad.l, y: Math.min(y1, y2), width: innerW, height: Math.max(1, Math.abs(y2 - y1)),
        fill: b.color, opacity: b.opacity || 0.5
      }));
    });

    if (!points.length) {
      const t = s('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle', fill: '#93a5b3', 'font-size': '12', 'font-family': 'inherit' });
      t.textContent = 'No readings in this window yet';
      svg.appendChild(t);
      return svg;
    }

    const path = points.map((p, i) => (typeof p.value === 'number' ? `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}` : '')).filter(Boolean).join(' ');
    const area = `${path} L${x(points.length - 1).toFixed(1)},${pad.t + innerH} L${x(0).toFixed(1)},${pad.t + innerH} Z`;

    const grad = s('linearGradient', { id: `g${Math.random().toString(36).slice(2, 8)}`, x1: 0, y1: 0, x2: 0, y2: 1 });
    grad.appendChild(s('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': 0.24 }));
    grad.appendChild(s('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': 0.01 }));
    const defs = s('defs');
    defs.appendChild(grad);
    svg.appendChild(defs);

    svg.appendChild(s('path', { d: area, fill: `url(#${grad.getAttribute('id')})`, stroke: 'none' }));
    svg.appendChild(s('path', { d: path, fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke' }));

    // markers for non-green points
    points.forEach((p, i) => {
      if (p.status && p.status !== 'green' && typeof p.value === 'number') {
        svg.appendChild(s('circle', { cx: x(i), cy: y(p.value), r: 3.2, fill: p.status === 'red' ? '#d33b3b' : '#c07a05', stroke: '#fff', 'stroke-width': 1.2 }));
      }
    });

    if (showAxis) {
      const ticks = Math.min(5, points.length);
      for (let i = 0; i < ticks; i += 1) {
        const idx = Math.round((i / Math.max(1, ticks - 1)) * (points.length - 1));
        const p = points[idx];
        if (!p) continue;
        const t = s('text', { x: x(idx), y: H - 6, 'text-anchor': i === 0 ? 'start' : i === ticks - 1 ? 'end' : 'middle', fill: '#93a5b3', 'font-size': '10', 'font-family': 'inherit' });
        t.textContent = new Date(p.t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Nairobi' });
        svg.appendChild(t);
      }
    }

    if (lastLabel && points.length) {
      const p = points[points.length - 1];
      if (typeof p.value === 'number') {
        svg.appendChild(s('circle', { cx: x(points.length - 1), cy: y(p.value), r: 4, fill: color, stroke: '#fff', 'stroke-width': 2 }));
      }
    }
    return svg;
  }

  /** Horizontal bar list, e.g. parameter pass-rate per zone. */
  function barList({ rows, max, colorFor = () => '#0d7f8c', valueFormat = (v) => v }) {
    const top = max || Math.max(1, ...rows.map((r) => r.value));
    const wrap = h('div', { class: 'stack-sm' });
    rows.forEach((r) => {
      wrap.appendChild(h('div', null,
        h('div', { class: 'spread', style: { marginBottom: '3px' } },
          h('span', { class: 'small', style: { fontWeight: '560' } }, r.label),
          h('span', { class: 'small muted' }, valueFormat(r.value))
        ),
        h('div', { style: { height: '7px', borderRadius: '6px', background: '#eef3f7', overflow: 'hidden' } },
          h('div', { style: { height: '100%', width: `${Math.max(2, (r.value / top) * 100)}%`, background: colorFor(r), borderRadius: '6px', transition: 'width .5s' } })
        )
      ));
    });
    return wrap;
  }

  window.Charts = { lineChart, barList };
})();
