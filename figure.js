// The 3D demo on the exercise and workout pages: one canvas that moves from page to page, so it keeps its place and loads each figure once.
// It never draws while the camera coach is open, so the pose tracker has the phone to itself. Without 3D the still pictures stay.
import { Screen, TINT, loadFigure, viewOf } from './fig.js';
import { FIGS } from './figs.js';

export const hasFig = (id) => id in FIGS;
// Lifts for the back look best from behind.
const BEHIND = new Set(['pull-ups', 'chin-ups', 'band-assisted-pull-up', 'scapular-pull-up', 'dumbbell-row-bilateral', 'dumbbell-shrug', 'band-pull-apart', 'band-back-fly', 'band-external-rotation']);
const P = (d) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`, PLAY = P('<path d="M8 5.500v13l10.500-6.500z" fill="currentColor"/>'), PAUSE = P('<path d="M8.500 6v12M15.500 6v12"/>');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const near = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const calm = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

let box, canvas, screen, dead = false, cur = null, want = null, host = null, seen = false, loop = 0, last = 0, spun = false;
const s = { t: 0, play: true, slow: false, mode: 'good', w: 0, from: 'good', yaw: 0, pitch: 0, zoom: 1, view: null, painted: '' };
export const state = s;

function build() {
  box = document.createElement('div'); box.className = 'fig3d';
  box.innerHTML = `<div class="figstage"><canvas role="img"></canvas><p class="fignote" role="status"></p>
    <div class="figbar"><button data-fig="play" aria-label="Pause">${PAUSE}</button><button data-fig="slow" aria-pressed="false">Slow</button><span class="grow"></span><button data-fig="front">Front</button><button data-fig="side">Side</button><button data-fig="back">Back</button></div></div>
    <div class="figmus"></div><div class="figforms" role="group" aria-label="Right form and common mistakes"></div>`;
  canvas = box.querySelector('canvas'); screen = new Screen(canvas); box.addEventListener('click', press); touch();
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fail(); });
  new IntersectionObserver((e) => { seen = e[e.length - 1].isIntersecting; wake(); }, { rootMargin: '40px' }).observe(canvas);
  new ResizeObserver(() => { size(); wake(); }).observe(canvas); document.addEventListener('visibilitychange', wake);
  const im = new Image(); im.onload = () => { screen.setSkin(im); wake(); }; im.src = 'fig/skin.webp';
}
function fail() { dead = true; cancelAnimationFrame(loop); loop = 0; box?.remove(); host?.classList.remove('live'); }
function size() { const d = Math.min(2, devicePixelRatio || 1), w = Math.round(canvas.clientWidth * d), h = Math.round(canvas.clientHeight * d); if (w && h && (canvas.width !== w || canvas.height !== h)) { canvas.width = w; canvas.height = h; } }

// Puts the 3D figure into the demo on this page, if there is one.
export function place(root) {
  host = root.querySelector('.demo[data-id]'); const id = host?.dataset.id; if (!host || dead || !hasFig(id)) { want = null; cancelAnimationFrame(loop); loop = 0; return; }
  try { if (!('DecompressionStream' in window)) throw 0; if (!box) build(); } catch { fail(); return; }
  const name = FIGS[id]; if (cur?.name === name) { attach(); return; } want = name; box.remove();
  loadFigure(name).then(({ fig, meshes }) => {
    if (want !== name || dead) return; cur = { name, fig, h: fig.h }; Object.assign(s, { t: 0, play: !calm(), slow: false, mode: 'good', from: 'good', w: 0, yaw: 0, pitch: 0, zoom: 1, view: null, painted: '' });
    fig.pose(0); screen.show(fig, meshes); words(host.getAttribute('aria-label') || ''); attach();
  }).catch(() => { if (want === name) { cur = null; host.classList.remove('live'); } }); // the pictures stay
}
function attach() { if (!host.contains(box)) host.append(box); host.classList.add('live'); size(); buttons(); wake(); }
function words(label) {
  const h = cur.h; canvas.setAttribute('aria-label', `${label}, 3D demo`);
  box.querySelector('.figmus').innerHTML = h.muscles.filter((m) => m[1] > 0).map(([n, v]) => `<span><i style="opacity:${Math.max(0.25, v)}"></i>${esc(n)}</span>`).join('');
  const f = box.querySelector('.figforms'); f.hidden = !h.wrong.length; f.innerHTML = [['good', 'Right form'], ...h.wrong].map(([k, t]) => `<button data-fig="form" data-k="${k}">${esc(t)}</button>`).join('');
}
function buttons() {
  const q = (k) => box.querySelector(`[data-fig=${k}]`); q('play').innerHTML = s.play ? PAUSE : PLAY; q('play').setAttribute('aria-label', s.play ? 'Pause' : 'Play'); q('slow').setAttribute('aria-pressed', s.slow); q('slow').classList.toggle('on', s.slow);
  box.querySelectorAll('[data-fig=form]').forEach((b) => { b.classList.toggle('on', b.dataset.k === s.mode); b.setAttribute('aria-pressed', b.dataset.k === s.mode); });
  const bad = cur?.h.wrong.find((x) => x[0] === s.mode), n = box.querySelector('.fignote'); n.textContent = bad ? `Avoid: ${bad[1].charAt(0).toLowerCase()}${bad[1].slice(1)}` : spun ? '' : 'Drag to spin, pinch to zoom'; n.classList.toggle('bad', !!bad);
}
function press(ev) {
  const b = ev.target.closest('[data-fig]'); if (!b || !cur) return; const k = b.dataset.fig; ev.stopPropagation();
  if (k === 'play') s.play = !s.play; else if (k === 'slow') { s.slow = !s.slow; s.play = true; } else if (k === 'form') { if (b.dataset.k !== s.mode) { s.from = s.mode; s.mode = b.dataset.k; s.w = 0; s.yaw = s.pitch = 0; s.zoom = 1; s.play = true; } }
  else { const to = { front: 0.25, side: Math.PI / 2, back: Math.PI - 0.25 }[k]; s.yaw = near(to - base().yaw); s.pitch = 0; }
  buttons(); wake();
}
// Where the camera stands for the form that is showing, before any drag.
function base() { const h = cur.h, v = viewOf(h.guides?.[s.mode] || h.camera, canvas.width / canvas.height || 1); v.dist *= 0.93; if (s.mode === 'good' && BEHIND.has(cur.name)) v.yaw = Math.PI - 0.5; return v; }

function touch() { // one finger spins, two fingers zoom; up and down still scrolls the page
  const on = new Map(); let gap = 0; const far = () => { const [a, b] = [...on.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  canvas.addEventListener('pointerdown', (e) => { on.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (on.size === 2) gap = far(); try { canvas.setPointerCapture(e.pointerId); } catch {} });
  canvas.addEventListener('pointermove', (e) => {
    const p = on.get(e.pointerId); if (!p || !cur) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (on.size === 2) { const g = far(); s.zoom = Math.min(2.6, Math.max(0.8, s.zoom * g / (gap || g))); gap = g; } else { s.yaw -= dx * 0.0105; s.pitch = Math.min(1.1, Math.max(-0.35, s.pitch + dy * 0.006)); if (s.view) { s.view.yaw = base().yaw + s.yaw; } }
    if (!spun) { spun = true; buttons(); } wake();
  });
  for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, (e) => on.delete(e.pointerId));
  canvas.addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); s.zoom = Math.min(2.6, Math.max(0.8, s.zoom * Math.exp(-e.deltaY / 200))); wake(); }, { passive: false });
  canvas.addEventListener('dblclick', () => { s.yaw = s.pitch = 0; s.zoom = 1; wake(); });
}

const may = () => !dead && cur && seen && !document.hidden && canvas.isConnected && document.getElementById('cam').hidden;
function wake() { if (!loop && may()) { last = 0; loop = requestAnimationFrame(tick); } }
export function tick(now) {
  loop = 0; if (!may()) return; const dt = last ? Math.min(0.1, (now - last) / 1000) : 0.016; if (last && dt < 0.013) { loop = requestAnimationFrame(tick); return; } last = now;
  const { fig, h } = cur, n = fig.frames, to = base(); to.yaw += s.yaw; to.pitch = Math.min(1.35, Math.max(-0.05, to.pitch + s.pitch)); to.dist /= s.zoom;
  if (s.play) s.t = (s.t + dt * h.fps * (s.slow ? 0.35 : 1)) % n;
  s.w = Math.min(1, s.w + dt / 0.6); const k = s.w * s.w * (3 - 2 * s.w), mix = {}; mix[s.from] = 1 - k; mix[s.mode] = (s.mode === s.from ? 1 : k); fig.pose(s.t, mix);
  const v = s.view ||= { ...to, target: [...to.target] }, e = 1 - Math.exp(-dt * 7); let moving = s.w < 1; v.target = v.target.map((x, i) => x + (to.target[i] - x) * e); const dy = near(to.yaw - v.yaw); v.yaw += dy * e; v.pitch += (to.pitch - v.pitch) * e; v.dist += (to.dist - v.dist) * e; moving ||= Math.abs(dy) > 0.002 || Math.abs(to.dist - v.dist) > 0.01 || Math.abs(to.pitch - v.pitch) > 0.002;
  const bad = h.wrong.find((x) => x[0] === s.mode), key = s.mode + (bad && s.w < 1 ? '.' : ''); if (s.painted !== key) { screen.paint((bad ? fig.spot(bad[2], h.guides?.[s.mode]?.radius || 0.1) : null) || fig.paint(h.muscles.map((m) => m[1]))); s.painted = key; }
  screen.draw(v, bad ? TINT.bad : TINT.work); if (s.play || moving) loop = requestAnimationFrame(tick);
}
