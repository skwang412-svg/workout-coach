// The graph under the camera, and the small history charts.
export const PHASE = { lift: { c: '#22c3dd', name: 'Lift' }, hold: { c: '#9ad62f', name: 'Squeeze' }, lower: { c: '#ff5d8f', name: 'Lowering' }, rest: { c: '#66707d', name: 'Ready' } };
const FONT = "'Barlow Semi Condensed','Roboto Condensed',sans-serif";

function fit(cv) { const d = Math.min(3, window.devicePixelRatio || 1), w = cv.clientWidth || 360, h = cv.clientHeight || 130; if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); } const g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); return [g, w, h]; }

// o: trace [{t,h,ph}], times from repTimes(), t0..t1 the window shown, now = playhead, unit label
export function drawGraph(cv, { trace, times = [], t0, t1, now, bad = [] }) {
  const [g, w, h] = fit(cv), L = 34, R = w - 8, top = 20, bot = h - 8;
  const pts = trace.filter((q) => q.t >= t0 - 100 && q.t <= t1 + 100); let lo = Infinity, hi = -Infinity;
  for (const q of trace) { if (q.h < lo) lo = q.h; if (q.h > hi) hi = q.h; }
  if (!(hi - lo > 3)) { const m = Number.isFinite(lo) ? (hi + lo) / 2 : 0; lo = m - 3; hi = m + 3; }
  const pad = (hi - lo) * 0.08, X = (t) => L + (R - L) * (t - t0) / (t1 - t0 || 1), Y = (v) => bot - (bot - top) * (v - lo + pad) / (hi - lo + 2 * pad);
  g.font = `500 12px ${FONT}`; g.fillStyle = '#9aa3ae'; g.textAlign = 'right'; g.textBaseline = 'middle';
  g.fillText(Math.round(hi), L - 6, Y(hi)); g.fillText(Math.round(lo), L - 6, Y(lo) - 4);
  g.save(); g.beginPath(); g.rect(L, 0, R - L, h); g.clip();
  times.forEach((r, k) => { const x0 = X(r.t0), x1 = X(times[k + 1]?.t0 ?? r.t1 + 300); if (x1 < L || x0 > R) return; g.fillStyle = k % 2 ? '#14171c' : '#101317'; g.fillRect(x0, 0, x1 - x0, h); g.fillStyle = bad[k] ? '#ff5d8f' : '#c9d0d8'; g.textAlign = 'left'; g.font = `600 13px ${FONT}`; g.fillText(k + 1, Math.max(x0, L) + 6, 10); });
  if (pts.length > 1) {
    const f = g.createLinearGradient(0, top, 0, bot); f.addColorStop(0, 'rgba(34,195,221,.34)'); f.addColorStop(1, 'rgba(34,195,221,.02)');
    g.beginPath(); g.moveTo(X(pts[0].t), h); for (const q of pts) g.lineTo(X(q.t), Y(q.h)); g.lineTo(X(pts[pts.length - 1].t), h); g.closePath(); g.fillStyle = f; g.fill();
    g.lineWidth = 3; g.lineJoin = g.lineCap = 'round';
    for (let i = 1; i < pts.length;) { const ph = pts[i].ph; g.beginPath(); g.moveTo(X(pts[i - 1].t), Y(pts[i - 1].h)); while (i < pts.length && pts[i].ph === ph) { g.lineTo(X(pts[i].t), Y(pts[i].h)); i++; } g.strokeStyle = PHASE[ph].c; g.stroke(); }
  }
  if (now != null) { let q = pts[0]; for (const p of pts) if (p.t <= now) q = p; if (q) { const x = X(now); g.fillStyle = '#fff'; g.fillRect(x - 1, 0, 2, h); g.beginPath(); g.arc(x, Y(q.h), 6, 0, 7); g.fill(); g.lineWidth = 2; g.strokeStyle = '#08090b'; g.stroke(); } }
  g.restore();
  return { time: (x) => t0 + (Math.max(L, Math.min(R, x)) - L) / (R - L) * (t1 - t0) };
}

// Lift, squeeze and lowering of each rep as one stacked bar per rep.
export function tempoBars(tempo, order = ['lift', 'hold', 'lower']) {
  const max = Math.max(3, ...tempo.map((r) => r[0] + r[1] + r[2])), at = { lift: 0, hold: 1, lower: 2 };
  return `<div class="bars" role="img" aria-label="Rep timing">${tempo.map((r) => `<i>${[...order].reverse().map((k) => `<u style="height:${(r[at[k]] / max * 100).toFixed(1)}%;background:${PHASE[k].c}"></u>`).join('')}</i>`).join('')}</div>`;
}
export const avgTempo = (tempo) => [0, 1, 2].map((i) => tempo.reduce((a, r) => a + r[i], 0) / (tempo.length || 1));

// One exercise over time. pts: [{ x: label, y, text }]
export function trend(pts, unit) {
  const w = 340, h = 150, L = 34, R = 326, T = 16, B = 122, ys = pts.map((p) => p.y); let lo = Math.min(...ys), hi = Math.max(...ys); if (hi === lo) { hi += 1; lo = Math.max(0, lo - 1); }
  const X = (i) => pts.length === 1 ? (L + R) / 2 : L + (R - L) * i / (pts.length - 1), Y = (v) => B - (B - T) * (v - lo) / (hi - lo), last = pts.length - 1;
  return `<svg class="trend" viewBox="0 0 ${w} ${h}" role="img" aria-label="Progress over time"><line x1="${L}" x2="${R}" y1="${B}" y2="${B}" stroke="#2a2f37"/><line x1="${L}" x2="${R}" y1="${T}" y2="${T}" stroke="#1d2127"/><text x="${L - 6}" y="${T + 4}" text-anchor="end">${hi}</text><text x="${L - 6}" y="${B + 4}" text-anchor="end">${lo}</text>
  <polyline points="${pts.map((p, i) => X(i) + ',' + Y(p.y)).join(' ')}" fill="none" stroke="#22c3dd" stroke-width="3" stroke-linejoin="round"/>${pts.map((p, i) => `<circle cx="${X(i)}" cy="${Y(p.y)}" r="5" fill="#22c3dd" stroke="#121418" stroke-width="2"><title>${p.text}</title></circle>`).join('')}
  <text x="${X(last)}" y="${Math.max(12, Y(pts[last].y) - 11)}" text-anchor="${last ? 'end' : 'middle'}" class="hi">${pts[last].y} ${unit}</text><text x="${L}" y="${h - 8}">${last ? pts[0].x : ''}</text><text x="${last ? R : (L + R) / 2}" y="${h - 8}" text-anchor="${last ? 'end' : 'middle'}">${pts[last].x}</text></svg>`;
}
