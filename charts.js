// Small SVG charts. One series per chart, so the title names it and no legend is needed.
import { PLATES, platesPerSide } from './logic.js';

const fmtDay = (t) => new Date(t).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
const num = (v) => String(Math.round(v * 10) / 10);

function ticks(min, max) {
  const span = max - min || 1;
  const raw = span / 3;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const out = [];
  for (let v = Math.floor(min / step) * step; ; v += step) { out.push(+v.toFixed(6)); if (v >= max) break; }
  return out;
}

// points: [{ t, v, note? }] oldest first
export function lineChart(points, { unit = '', label }) {
  if (points.length < 2) return `<p class="empty">${points.length ? `One entry so far: ${num(points[0].v)} ${unit}. The chart starts with the second.` : 'Nothing logged yet.'}</p>`;
  const W = 340, H = 180, L = 36, R = 14, T = 14, B = 24;
  const vs = points.map((p) => p.v);
  let lo = Math.min(...vs), hi = Math.max(...vs);
  if (lo === hi) { lo -= 1; hi += 1; }
  const ys = ticks(lo, hi);
  lo = ys[0]; hi = ys[ys.length - 1];
  const t0 = points[0].t, t1 = points[points.length - 1].t;
  const x = (t) => L + ((t - t0) / (t1 - t0 || 1)) * (W - L - R);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const pts = points.map((p) => ({ x: +x(p.t).toFixed(1), y: +y(p.v).toFixed(1), d: fmtDay(p.t), v: `${num(p.v)} ${unit}`.trim(), n: p.note || '' }));
  const last = pts[pts.length - 1];
  const json = JSON.stringify(pts).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return `<div class="chart" data-points="${json}" tabindex="0" role="img" aria-label="${label}: ${num(vs[0])} to ${num(vs[vs.length - 1])} ${unit}">
    <svg viewBox="0 0 ${W} ${H}">
      ${ys.map((v) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="tick" x="${L - 6}" y="${y(v) + 3.5}" text-anchor="end">${num(v)}</text>`).join('')}
      <text class="tick" x="${L}" y="${H - 6}">${fmtDay(t0)}</text><text class="tick" x="${W - R}" y="${H - 6}" text-anchor="end">${fmtDay(t1)}</text>
      <polyline class="line" points="${pts.map((p) => `${p.x},${p.y}`).join(' ')}"/>
      <line class="cross" y1="${T}" y2="${H - B}" x1="${last.x}" x2="${last.x}" hidden/>
      <circle class="dot" r="4.5" cx="${last.x}" cy="${last.y}"/>
    </svg><div class="tip" hidden></div></div>`;
}

export function wireCharts(root) {
  for (const el of root.querySelectorAll('.chart')) {
    const pts = JSON.parse(el.dataset.points);
    const tip = el.querySelector('.tip'), dot = el.querySelector('.dot'), cross = el.querySelector('.cross');
    let at = pts.length - 1;
    const show = (i) => {
      at = Math.max(0, Math.min(pts.length - 1, i));
      const p = pts[at];
      dot.setAttribute('cx', p.x); dot.setAttribute('cy', p.y);
      cross.setAttribute('x1', p.x); cross.setAttribute('x2', p.x); cross.removeAttribute('hidden');
      tip.hidden = false;
      tip.textContent = [p.v, p.d, p.n].filter(Boolean).join(' · ');
      const box = el.getBoundingClientRect().width, w = tip.offsetWidth, cx = (p.x / 340) * box;
      tip.style.left = `${Math.max(0, Math.min(box - w, cx - w / 2))}px`;
    };
    const hide = () => { show(pts.length - 1); tip.hidden = true; cross.setAttribute('hidden', ''); };
    const move = (e) => {
      const box = el.getBoundingClientRect(), px = ((e.clientX - box.left) / box.width) * 340;
      show(pts.reduce((b, p, i) => (Math.abs(p.x - px) < Math.abs(pts[b].x - px) ? i : b), 0));
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerdown', move);
    el.addEventListener('pointerleave', hide);
    el.addEventListener('blur', hide);
    el.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') show(at - 1); if (e.key === 'ArrowRight') show(at + 1); });
  }
}

export function barRows(rows, unit) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return `<div class="bars">${rows.map((r) => `<div class="bar-row"><span>${r.label}</span><i><b style="width:${(r.value / max) * 100}%"></b></i><span class="num">${r.value}${unit}</span></div>`).join('')}</div>`;
}

const PLATE_H = { 25: 60, 20: 60, 15: 54, 10: 46, 5: 36, 2.5: 28, 1.25: 22 };
// One end of the bar, loaded. Colours follow competition plates.
export function barbell(total, bar) {
  const { plates, leftover, below } = platesPerSide(total, bar);
  if (below || !Number.isFinite(total)) return `<p class="load-note">The bar alone is ${bar} kg.</p>`;
  let x = 66;
  const blocks = plates.map((p) => { const w = p >= 10 ? 13 : 9, h = PLATE_H[p], s = `<rect class="p${String(p).replace('.', '_')}" x="${x}" y="${34 - h / 2}" width="${w}" height="${h}" rx="2"/>`; x += w + 2; return s; }).join('');
  const width = Math.max(200, x + 40);
  const count = PLATES.filter((p) => plates.includes(p)).map((p) => { const n = plates.filter((q) => q === p).length; return n > 1 ? `${n} × ${p}` : `${p}`; });
  return `<div class="load"><svg viewBox="0 0 ${width} 68" style="width:${width}px" aria-hidden="true"><rect class="shaft" x="0" y="31" width="58" height="6"/><rect class="collar" x="58" y="24" width="6" height="20" rx="1"/><rect class="sleeve" x="64" y="29" width="${width - 70}" height="10" rx="2"/>${blocks}</svg>
    <p class="load-note">${plates.length ? `Each side: ${count.join(' + ')} kg` : 'Empty bar'}${leftover ? ` (${leftover} kg short of an exact load)` : ''}</p></div>`;
}
