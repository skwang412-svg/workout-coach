// The 3D figure. Reads the motion files of TalktoFit 3D Exercises (MIT, see README) and draws them with plain WebGL 2.
// The skinning follows that project's published format and its web player. Everything above "the screen" runs without a page, so tests can check it.
const V3 = (x = 0, y = 0, z = 0) => [x, y, z], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a) => Math.hypot(a[0], a[1], a[2]), unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const mulQ = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const conj = (q) => [-q[0], -q[1], -q[2], q[3]];
const turn = (q, v) => { const t = cross(q, v).map((x) => 2 * x), c = cross(q, t); return [v[0] + q[3] * t[0] + c[0], v[1] + q[3] * t[1] + c[1], v[2] + q[3] * t[2] + c[2]]; };
// Rotation part of a row-major 3x4 matrix, as a quaternion.
function quat(m, k = 0) {
  const a = m[k], b = m[k + 1], c = m[k + 2], d = m[k + 4], e = m[k + 5], f = m[k + 6], g = m[k + 8], h = m[k + 9], i = m[k + 10], t = a + e + i; let q;
  if (t > 0) { const s = 2 * Math.sqrt(t + 1); q = [(h - f) / s, (c - g) / s, (d - b) / s, s / 4]; } else if (a > e && a > i) { const s = 2 * Math.sqrt(1 + a - e - i); q = [s / 4, (b + d) / s, (c + g) / s, (h - f) / s]; }
  else if (e > i) { const s = 2 * Math.sqrt(1 + e - a - i); q = [(b + d) / s, s / 4, (f + h) / s, (c - g) / s]; } else { const s = 2 * Math.sqrt(1 + i - a - e); q = [(c + g) / s, (f + h) / s, s / 4, (d - b) / s]; }
  const l = Math.hypot(...q) || 1; return q.map((x) => x / l);
}
function slerp(a, b, t) {
  let c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]; if (c < 0) { b = b.map((x) => -x); c = -c; }
  let u = 1 - t, v = t; if (c < 0.9995) { const w = Math.acos(c), s = Math.sin(w); u = Math.sin(u * w) / s; v = Math.sin(v * w) / s; }
  const q = [a[0] * u + b[0] * v, a[1] * u + b[1] * v, a[2] * u + b[2] * v, a[3] * u + b[3] * v], l = Math.hypot(...q) || 1; return q.map((x) => x / l);
}
const at34 = (m, k, p) => [m[k] * p[0] + m[k + 1] * p[1] + m[k + 2] * p[2] + m[k + 3], m[k + 4] * p[0] + m[k + 5] * p[1] + m[k + 6] * p[2] + m[k + 7], m[k + 8] * p[0] + m[k + 9] * p[1] + m[k + 10] * p[2] + m[k + 11]];
const rowsOf = (q) => { const [x, y, z, w] = q; return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]; };
// Column-major 4x4 for WebGL, from a turn, a place and a stretch along y.
const mat4 = (q, p, sy = 1) => { const r = rowsOf(q); return [r[0], r[3], r[6], 0, r[1] * sy, r[4] * sy, r[7] * sy, 0, r[2], r[5], r[8], 0, p[0], p[1], p[2], 1]; };
export const mul4 = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[4 * c + r] += a[4 * k + r] * b[4 * c + k]; return o; };

// ---------- files ----------
// Packed by tools/fig/pack.py: 'FIG1', header length, JSON, then the arrays. Whole numbers stand for fractions times a scale.
export function readPack(buf) {
  const v = new DataView(buf); if (v.getUint32(0) !== 0x46494731) throw new Error('Not a figure file');
  const start = v.getUint32(4, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, start - 8))), kept = {};
  const get = (k) => { if (kept[k]) return kept[k]; const [t, o, n, s] = h.layout[k]; if (t === 'u8') return (kept[k] = new Uint8Array(buf, start + o, n)); if (t === 'u16') return (kept[k] = new Uint16Array(buf, start + o, n)); const q = new Int16Array(buf, start + o, n), f = new Float32Array(n); for (let i = 0; i < n; i++) f[i] = q[i] * s; return (kept[k] = f); };
  return { h, get, has: (k) => k in h.layout };
}

const HEIGHT = 1.82; // of the male body these files are made for
function joint(name, rig) {
  const s = name.endsWith('L') ? -1 : 1, at = (x, y, z) => [s * x * HEIGHT, y * HEIGHT, z * HEIGHT], open = rig.includes('-palm-'), j = { name, pivot: null, rest: [0, 0, 0, 1], origin: V3() };
  if (name.startsWith('upper')) j.pivot = at(0.106, 0.782, -0.029);
  if (name.startsWith('fore')) j.pivot = at(0.162, 0.641, -0.032);
  if (name.startsWith('grip')) {
    const along = unit([s * (open ? 0.38 : 0.35), -1, open ? 0.12 : 0.1]), side = unit(cross(along, [0, 0, open ? -1 : 1])), z = cross(side, along);
    j.rest = quat([side[0], along[0], z[0], 0, side[1], along[1], z[1], 0, side[2], along[2], z[2], 0]);
    j.origin = add(at(0.212, 0.52, -0.004), turn(j.rest, [0, 0.09, open ? 0 : 0.015])); j.pivot = V3();
  }
  return j;
}

export class Figure {
  constructor(clip, rig, body) {
    const h = this.h = clip.h, names = body.h.joints, n = this.n = names.length; this.clip = clip;
    this.joints = names.map((x) => joint(x, h.rig)); this.hands = (h.propJoints || []).map((x) => names.indexOf(x)); for (const i of this.hands) this.joints[i].pivot ??= V3();
    this.depth = clip.get('depth'); this.frames = this.depth.length; this.fps = h.fps; this.now = new Float64Array(n * 12); this.real = new Float64Array(n * 4); this.dual = new Float64Array(n * 4); this.tmp = new Float64Array(12);
    this.timing = {}; for (const [m, k] of Object.entries(h.timings || {})) this.timing[m] = clip.get(k);
    this.moving = (h.parts || []).filter((p) => p.length === 4).length; this.ends = new Float32Array(this.moving * 6); this.bar = V3(); this.paths = {};
    for (const [m, k] of Object.entries(h.paths)) this.paths[m] = { s: clip.get(k), keys: clip.get(k).length / 12 / n, bar: h.prop && !h.propJoints ? clip.get(k + 'Bar') : null, parts: this.moving ? clip.get(k + 'Parts') : null };
    this.spans = rig.get('spans'); this.bones = rig.get('bones'); this.bind = rig.get('bind'); this.weld = body.get('weld'); this.uv = body.get('uv');
    const N = this.spans.length; this.points = new Float32Array(N * 3); this.normals = new Float32Array(N * 3); this.arm = new Uint8Array(N); this.rest = new Float32Array(N * 3);
    for (let i = 0, c = 0; i < N; i++) { let v = V3(); for (let j = 0; j < this.spans[i]; j++, c++) { const J = this.joints[this.bones[c]], w = this.bind[4 * c + 3]; v = add(add(v, turn(J.rest, [this.bind[4 * c], this.bind[4 * c + 1], this.bind[4 * c + 2]])), J.origin, w); if (this.spans[i] > 1 && w > 0 && /^(upper|fore)/.test(J.name)) this.arm[i] = 1; } this.rest.set(v, 3 * i); }
    // Triangles of the resting body first, then one group per muscle.
    const src = body.get('indices'), faces = clip.get('faces'), used = new Set(faces), order = []; for (let f = 0; f < src.length / 3; f++) if (!used.has(f)) order.push(f); order.push(...faces);
    this.indices = new Uint16Array(src.length); order.forEach((f, i) => this.indices.set(src.subarray(3 * f, 3 * f + 3), 3 * i)); this.tri = this.indices.map((i) => this.weld[i]);
    this.pos = new Float32Array(this.weld.length * 3); this.nor = new Float32Array(this.weld.length * 3);
  }

  // mix: how much of each form, for example { good: 1 } or { good: .4, flare: .6 }.
  pose(frame, mix = { good: 1 }) {
    const { joints, now, tmp, n, ends } = this; now.fill(0); ends.fill(0); this.bar = V3(); let total = 0;
    const F = Math.min(this.frames - 1, Math.floor(frame)), frac = frame - F;
    for (const [m, w] of Object.entries(mix)) {
      if (!(w > 0)) continue; const P = this.paths[m] || this.paths.good, D = this.timing[m] || this.depth, d0 = D[F], d1 = D[(F + 1) % this.frames], x = (Math.abs(d1 - d0) < 0.5 ? d0 + (d1 - d0) * frac : d0) * (P.keys - 1), key = Math.min(Math.floor(x), P.keys - 2), t = x - key;
      for (let i = 0; i < n; i++) {
        const a = 12 * (n * key + i), b = a + 12 * n, k = 12 * i, pv = joints[i].pivot;
        if (pv) { this.blend(P.s, a, P.s, b, t, pv, total ? tmp : now, total ? 0 : k); if (total) this.blend(now, k, tmp, 0, w / (total + w), pv, now, k); } else for (let c = 0; c < 12; c++) now[k + c] += w * (P.s[a + c] + t * (P.s[b + c] - P.s[a + c]));
      }
      total += w;
      if (P.bar) for (let c = 0; c < 3; c++) this.bar[c] += w * (P.bar[3 * key + c] + t * (P.bar[3 * key + 3 + c] - P.bar[3 * key + c]));
      if (P.parts) for (let c = 0, s = ends.length * key; c < ends.length; c++) ends[c] += w * (P.parts[s + c] + t * (P.parts[s + ends.length + c] - P.parts[s + c]));
    }
    this.bend(); this.shade();
    const { weld, pos, nor, points: p, normals: q } = this; for (let i = 0; i < weld.length; i++) { const k = 3 * weld[i], j = 3 * i; pos[j] = p[k]; pos[j + 1] = p[k + 1]; pos[j + 2] = p[k + 2]; nor[j] = q[k]; nor[j + 1] = q[k + 1]; nor[j + 2] = q[k + 2]; }
  }
  // Blend two joint poses around the joint, so a limb keeps its length.
  blend(a, i, b, j, t, pivot, out, k) {
    if (t <= 0 || t >= 1) { const [f, s] = t <= 0 ? [a, i] : [b, j]; for (let c = 0; c < 12; c++) out[k + c] = f[s + c]; return; }
    const pa = at34(a, i, pivot), pb = at34(b, j, pivot), q = slerp(quat(a, i), quat(b, j), t), r = rowsOf(q), o = turn(q, pivot);
    for (let c = 0; c < 3; c++) { out[k + 4 * c] = r[3 * c]; out[k + 4 * c + 1] = r[3 * c + 1]; out[k + 4 * c + 2] = r[3 * c + 2]; out[k + 4 * c + 3] = pa[c] + t * (pb[c] - pa[c]) - o[c]; }
  }
  bend() {
    const { joints, now, real, dual, spans, bones, bind, arm, rest, points } = this;
    for (let i = 0; i < joints.length; i++) { const k = 12 * i, q = mulQ(quat(now, k), conj(joints[i].rest)), v = sub([now[k + 3], now[k + 7], now[k + 11]], turn(q, joints[i].origin)); real.set(q, 4 * i); dual.set(mulQ([v[0] / 2, v[1] / 2, v[2] / 2, 0], q), 4 * i); }
    for (let i = 0, c = 0; i < spans.length; i++) {
      const end = c + spans[i]; let x = 0, y = 0, z = 0;
      if (arm[i]) { // dual quaternions keep the shoulder and elbow round
        let a = 0, b = 0, d = 0, e = 0, f = 0, g = 0, h = 0, l = 0;
        for (; c < end; c++) { const o = 4 * bones[c]; let w = bind[4 * c + 3]; if (a * real[o] + b * real[o + 1] + d * real[o + 2] + e * real[o + 3] < 0) w = -w; a += w * real[o]; b += w * real[o + 1]; d += w * real[o + 2]; e += w * real[o + 3]; f += w * dual[o]; g += w * dual[o + 1]; h += w * dual[o + 2]; l += w * dual[o + 3]; }
        const L = Math.hypot(a, b, d, e) || 1; a /= L; b /= L; d /= L; e /= L; f /= L; g /= L; h /= L; l /= L;
        const px = rest[3 * i], py = rest[3 * i + 1], pz = rest[3 * i + 2], tx = 2 * (b * pz - d * py), ty = 2 * (d * px - a * pz), tz = 2 * (a * py - b * px);
        x = px + e * tx + b * tz - d * ty + 2 * (-l * a + f * e - g * d + h * b); y = py + e * ty + d * tx - a * tz + 2 * (-l * b + f * d + g * e - h * a); z = pz + e * tz + a * ty - b * tx + 2 * (-l * d - f * b + g * a + h * e);
      } else for (; c < end; c++) { const k = 12 * bones[c], q = 4 * c, bx = bind[q], by = bind[q + 1], bz = bind[q + 2], w = bind[q + 3]; x += now[k] * bx + now[k + 1] * by + now[k + 2] * bz + now[k + 3] * w; y += now[k + 4] * bx + now[k + 5] * by + now[k + 6] * bz + now[k + 7] * w; z += now[k + 8] * bx + now[k + 9] * by + now[k + 10] * bz + now[k + 11] * w; }
      points[3 * i] = x; points[3 * i + 1] = y; points[3 * i + 2] = z;
    }
  }
  shade() {
    const { points: p, normals: n, tri } = this; n.fill(0);
    for (let i = 0; i < tri.length; i += 3) { const a = 3 * tri[i], b = 3 * tri[i + 1], c = 3 * tri[i + 2], ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; n[a] += x; n[a + 1] += y; n[a + 2] += z; n[b] += x; n[b + 1] += y; n[b + 2] += z; n[c] += x; n[c + 1] += y; n[c + 2] += z; }
    for (let i = 0; i < n.length; i += 3) { const l = Math.sqrt(n[i] * n[i] + n[i + 1] * n[i + 1] + n[i + 2] * n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  }
  // Where everything he holds or lies on is right now: [mesh name or part number, matrix].
  props() {
    const out = [], h = this.h; if (h.set) out.push(['set', mat4([0, 0, 0, 1], V3())]);
    for (const [name, x, y, z, a, b, c, d] of h.pieces || []) out.push([name, mat4([a, b, c, d], [x, y, z])]);
    if (h.prop) { if (this.hands.length) for (const i of this.hands) out.push([h.prop, mat4(quat(this.now, 12 * i), [this.now[12 * i + 3], this.now[12 * i + 7], this.now[12 * i + 11]])]); else out.push([h.prop, mat4([0, 0, 0, 1], this.bar)]); }
    let k = 0; (h.parts || []).forEach((p, i) => { const e = p.length === 4 ? this.ends.subarray(6 * k, 6 * k++ + 6) : p.slice(4), a = [e[0], e[1], e[2]], b = [e[3], e[4], e[5]], d = sub(b, a), l = len(d); if (l < 1e-4) return; const u = unit(d), q = u[1] < -0.9999 ? [1, 0, 0, 0] : (() => { const c = cross([0, 1, 0], u), z = [c[0], c[1], c[2], 1 + u[1]], L = Math.hypot(...z); return z.map((x) => x / L); })(); out.push([i, mat4(q, add(a, d, 0.5), l)]); });
    return out;
  }
  // How strongly each vertex takes the muscle color: one number per muscle, faded at the edges along the skin.
  paint(shares) {
    const { tri, h } = this, N = this.spans.length; let w = new Float32Array(N); const k = new Float32Array(N); let s = 0;
    h.counts.forEach((size, g) => { const v = g ? Math.min(1, shares[g - 1] ?? 0) : 0; for (let i = s; i < s + size; i++) { w[tri[i]] += v; k[tri[i]]++; } s += size; });
    for (let i = 0; i < N; i++) { k[i] = 1 / Math.max(1, k[i]); w[i] *= k[i]; }
    for (let r = 0; r < 5; r++) { const next = new Float32Array(N); for (let i = 0; i < tri.length; i += 3) { const a = tri[i], b = tri[i + 1], c = tri[i + 2], m = (w[a] + w[b] + w[c]) / 3; next[a] += m; next[b] += m; next[c] += m; } for (let i = 0; i < N; i++) next[i] *= k[i]; w = next; }
    return this.weld.length ? Float32Array.from(this.weld, (i) => w[i]) : w;
  }
  // The spot of a mistake, fading out over `radius`, in the pose it is in now.
  spot(region, radius) {
    const { points: p, tri } = this, N = this.spans.length, d = new Float32Array(N).fill(Infinity); let edge = []; for (const s of 'LR') if (this.clip.has(region + s)) edge.push(...this.clip.get(region + s)); if (!edge.length) return null; for (const i of edge) d[i] = 0;
    this.near ||= (() => { const e = Array.from({ length: N }, () => []); for (let i = 0; i < tri.length; i += 3) { e[tri[i]].push(tri[i + 1]); e[tri[i + 1]].push(tri[i + 2]); e[tri[i + 2]].push(tri[i]); } return e; })();
    while (edge.length) { const next = []; for (const a of edge) for (const b of this.near[a]) { const x = d[a] + Math.hypot(p[3 * a] - p[3 * b], p[3 * a + 1] - p[3 * b + 1], p[3 * a + 2] - p[3 * b + 2]); if (x < radius && x < d[b]) { d[b] = x; next.push(b); } } edge = next; }
    return Float32Array.from(this.weld, (i) => Math.max(0, 1 - d[i] / radius));
  }
}

// A cylinder, box or ball, one unit long along y.
export function primitive([shape, w, d]) {
  const P = [], N = [], I = [], v = (p, n) => { P.push(p[0] * w, p[1], p[2] * d); N.push(...unit([n[0] / w, n[1], n[2] / d])); return P.length / 3 - 1; };
  if (shape === 1) for (const [n, u, r] of [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]]]) for (const s of [1, -1]) { const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => v([0, 1, 2].map((c) => (n[c] * s + u[c] * a + r[c] * b) / 2), n.map((x) => x * s))); I.push(q[0], q[1], q[2], q[0], q[2], q[3]); }
  else if (shape === 0) { for (let i = 0; i <= 20; i++) { const a = i / 20 * 2 * Math.PI, x = Math.cos(a), z = Math.sin(a); for (const y of [-0.5, 0.5]) v([x / 2, y, z / 2], [x, 0, z]); if (i) { const k = 2 * i; I.push(k - 2, k - 1, k, k, k - 1, k + 1); } } for (const y of [-0.5, 0.5]) { const c = v([0, y, 0], [0, y * 2, 0]); for (let i = 0; i <= 20; i++) { const a = i / 20 * 2 * Math.PI; v([Math.cos(a) / 2, y, Math.sin(a) / 2], [0, y * 2, 0]); if (i) I.push(c, c + i, c + i + 1); } } }
  else for (let i = 0; i <= 12; i++) for (let j = 0; j <= 18; j++) { const a = i / 12 * Math.PI, b = j / 18 * 2 * Math.PI, n = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)]; const k = v(n.map((x) => x / 2), n); if (i && j) I.push(k, k - 1, k - 19, k - 1, k - 20, k - 19); }
  return { pos: new Float32Array(P), nor: new Float32Array(N), idx: new Uint16Array(I) };
}

// ---------- camera and light ----------
const FOV = 12 * Math.PI / 180, TAN = Math.tan(FOV / 2);
export const viewOf = (f, aspect) => ({ target: [...f.center], yaw: Math.atan2(f.from[0], f.from[2]), pitch: Math.asin(unit(f.from)[1]), dist: Math.max(f.height, f.width / aspect) * 0.98 / (2 * TAN) });
export function camera({ target, yaw, pitch, dist }, aspect) {
  const d = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)], eye = add(target, d, dist), x = unit(cross([0, 1, 0], d)), y = cross(d, x), n = Math.max(0.5, dist - 4), f = dist + 6, k = 1 / TAN;
  return { eye, vp: mul4([k / aspect, 0, 0, 0, 0, k, 0, 0, 0, 0, -(f + n) / (f - n), -1, 0, 0, -2 * f * n / (f - n), 0], [x[0], y[0], d[0], 0, x[1], y[1], d[1], 0, x[2], y[2], d[2], 0, -dot(x, eye), -dot(y, eye), -dot(d, eye), 1]) };
}
// The key light turns with the camera, so the figure is always lit from the upper left of the picture.
export function light(yaw, c = [0, 0.9, 0], r = 1.9) {
  const a = yaw - 0.75, d = unit([Math.sin(a) * 0.62, 0.86, Math.cos(a) * 0.62]), e = add(c, d, 5), x = unit(cross([0, 1, 0], d)), y = cross(d, x);
  return { dir: d, vp: mul4([1 / r, 0, 0, 0, 0, 1 / r, 0, 0, 0, 0, -2 / 9, 0, 0, 0, -1.1, 1], [x[0], y[0], d[0], 0, x[1], y[1], d[1], 0, x[2], y[2], d[2], 0, -dot(x, e), -dot(y, e), -dot(d, e), 1]) };
}

const HEAD = '#version 300 es\nprecision highp float;precision highp int;precision highp sampler2DShadow;\n';
export const SHADER = {
  meshV: HEAD + `layout(location=0) in vec3 aPos;layout(location=1) in vec3 aNor;layout(location=2) in vec2 aUv;layout(location=3) in float aPaint;
uniform mat4 uVP,uM,uLVP;out vec3 vP,vN;out vec2 vUv;out float vPaint;out vec4 vL;
void main(){vec4 p=uM*vec4(aPos,1.);vP=p.xyz;vN=mat3(uM)*aNor;vUv=aUv;vPaint=aPaint;vL=uLVP*vec4(p.xyz+normalize(vN)*.012,1.);gl_Position=uVP*p;}`,
  meshF: HEAD + `in vec3 vP,vN;in vec2 vUv;in float vPaint;in vec4 vL;out vec4 o;
uniform vec3 uEye,uKey,uColor,uTint;uniform float uBody,uRough,uMetal,uYaw;uniform sampler2D uSkin;uniform sampler2DShadow uShadow;
float shade(){vec3 s=vL.xyz/vL.w*.5+.5;float a=0.;for(int i=0;i<9;i++){vec2 d=vec2(float(i%3)-1.,float(i/3)-1.)/1024.*1.6;a+=texture(uShadow,vec3(s.xy+d,s.z-.0025));}return a/9.;}
float ggx(vec3 n,vec3 v,vec3 l,float r){vec3 h=normalize(v+l);float a=r*r,a2=a*a,c=max(dot(n,h),0.),d=c*c*(a2-1.)+1.;float k=(r+1.)*(r+1.)/8.,nl=max(dot(n,l),0.),nv=max(dot(n,v),1e-3);return a2/(3.1416*d*d)/(4.*(nl*(1.-k)+k)*(nv*(1.-k)+k)+1e-4)*nl;}
void main(){vec3 n=normalize(vN),v=normalize(uEye-vP);if(dot(n,v)<0.)n=-n;
float ys=sin(uYaw),yc=cos(uYaw);vec3 r1=normalize(vec3(ys*-.55+yc*.85,.35,yc*-.55-ys*.85)),r2=normalize(vec3(ys*-.7-yc*.75,.25,yc*-.7+ys*.75));
vec3 base=uColor;float ao=1.,mark=0.;
if(uBody>.5){float t=texture(uSkin,vUv).r;ao=mix(.32,1.,smoothstep(.25,1.,t));base=vec3(.40,.42,.455)*mix(.42,1.,t);mark=smoothstep(0.,1.,clamp(vPaint,0.,1.));base=mix(base,uTint*mix(.45,1.,t),mark*.96);}
float s=shade(),nl=max(dot(n,uKey),0.),up=n.y*.5+.5;
vec3 dif=vec3(1.,.97,.93)*2.35*nl*s+mix(vec3(.10,.105,.12),vec3(.36,.39,.45),up)*ao+vec3(.35,.45,.6)*(max(dot(n,r1),0.)*.55+max(dot(n,r2),0.)*.35);
float spec=ggx(n,v,uKey,uRough)*s*2.6+ggx(n,v,r1,uRough)*2.2+ggx(n,v,r2,uRough)*1.5,fr=pow(1.-max(dot(n,v),0.),4.);
vec3 f0=mix(vec3(.04),base,uMetal),c=base*dif*(1.-uMetal*.75)/3.1416*2.05+f0*spec*3.+vec3(.55,.68,.85)*fr*.28*(.4+up)*ao+uTint*mark*(.20+.25*fr);
c=c*(2.51*c+.03)/(c*(2.43*c+.59)+.14);o=vec4(pow(clamp(c,0.,1.),vec3(1./2.2)),1.);}`,
  depthV: HEAD + 'layout(location=0) in vec3 aPos;uniform mat4 uM,uLVP;void main(){gl_Position=uLVP*uM*vec4(aPos,1.);}',
  depthF: HEAD + 'void main(){}',
  backV: HEAD + 'out vec2 vQ;void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));vQ=p*2.-1.;gl_Position=vec4(vQ,1.,1.);}',
  backF: HEAD + 'in vec2 vQ;out vec4 o;void main(){float d=length((vQ-vec2(0.,.12))*vec2(.8,.72));vec3 c=mix(vec3(.135,.148,.17),vec3(.031,.035,.043),smoothstep(.05,1.15,d));float g=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);o=vec4(c+(g-.5)/255.,1.);}',
  floorV: HEAD + 'out vec3 vP;out vec4 vL;uniform mat4 uVP,uLVP;uniform vec3 uMid;void main(){vec2 p=vec2(float(gl_VertexID&1),float(gl_VertexID>>1))*2.-1.;vP=vec3(p.x*3.2+uMid.x,-.002,p.y*3.2+uMid.z);vL=uLVP*vec4(vP,1.);gl_Position=uVP*vec4(vP,1.);}',
  floorF: HEAD + `in vec3 vP;in vec4 vL;out vec4 o;uniform vec3 uMid;uniform vec4 uSpots[8];uniform sampler2DShadow uShadow;
float shade(){vec3 s=vL.xyz/vL.w*.5+.5;if(any(lessThan(s,vec3(0.)))||any(greaterThan(s,vec3(1.))))return 1.;float a=0.;for(int i=0;i<25;i++){vec2 d=vec2(float(i%5)-2.,float(i/5)-2.)/1024.*2.2;a+=texture(uShadow,vec3(s.xy+d,s.z-.002));}return a/25.;}
void main(){float d=length(vP.xz-uMid.xz),pool=smoothstep(2.3,.1,d),k=mix(.42,1.,shade());for(int i=0;i<8;i++)if(uSpots[i].z>0.)k*=1.-uSpots[i].w*.8*smoothstep(uSpots[i].z,0.,length(vP.xz-uSpots[i].xy));
vec3 c=vec3(.235,.25,.275)*k;o=vec4(c,pool*pool*.85);}`,
};
export const TINT = { work: [0.78, 0.022, 0.012], bad: [1, 0.3, 0.0] };
export const lin = (hex) => [16, 8, 0].map((s) => (((hex >> s) & 255) / 255) ** 2.2);
// Bare metal, rubber and bands from the color in the file. The exercise mat gets the app's own dark teal.
export const surface = (hex) => { if (hex === 7312312) return { c: [0.006, 0.038, 0.046], rough: 0.75, metal: 0 }; const [r, g, b] = lin(hex), l = (r + g + b) / 3, grey = Math.max(r, g, b) - Math.min(r, g, b) < 0.09; return grey && l > 0.35 ? { c: [0.6, 0.62, 0.65], rough: 0.32, metal: 0.85 } : { c: l < 0.03 ? [0.045, 0.048, 0.055] : [r, g, b], rough: 0.5, metal: 0 }; };

// A file from the figure folder, unpacked once.
const files = {};
export const fetchPack = (name) => (files[name] ||= fetch(`fig/${name}.bin`).then((r) => { if (!r.ok) throw new Error(`${name}: ${r.status}`); return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); }).then(readPack).catch((e) => { delete files[name]; throw e; }));

// ---------- the screen ----------
export class Screen {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' }); if (!gl) throw new Error('No WebGL 2'); this.canvas = canvas;
    const make = (v, f) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); gl.attachShader(p, o); } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Shader: ' + (gl.getProgramInfoLog(p) || 'no link')); const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[n] = gl.getUniformLocation(p, n); } return { p, u }; };
    this.mesh = make(SHADER.meshV, SHADER.meshF); this.depth = make(SHADER.depthV, SHADER.depthF); this.back = make(SHADER.backV, SHADER.backF); this.floor = make(SHADER.floorV, SHADER.floorF);
    const t = this.shadow = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, 1024, 1024);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.none = gl.createVertexArray(); this.skin = gl.createTexture(); this.things = new Map(); this.body = null;
  }
  setSkin(image) { const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, this.skin); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, image); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); const x = gl.getExtension('EXT_texture_filter_anisotropic'); if (x) gl.texParameteri(gl.TEXTURE_2D, x.TEXTURE_MAX_ANISOTROPY_EXT, 8); }
  buffers(list, idx, use) { // one vertex array: [slot, size, type, normalized, data]
    const gl = this.gl, vao = gl.createVertexArray(), made = []; gl.bindVertexArray(vao);
    for (const [slot, size, type, norm, data] of list) { const b = gl.createBuffer(); made.push(b); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, use); gl.enableVertexAttribArray(slot); gl.vertexAttribPointer(slot, size, type, norm, 0, 0); }
    const i = gl.createBuffer(); made.push(i); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW); gl.bindVertexArray(null); return { vao, made, n: idx.length };
  }
  drop(o) { if (!o) return; const gl = this.gl; gl.deleteVertexArray(o.vao); o.made.forEach((b) => gl.deleteBuffer(b)); }
  // meshes: name -> { pos, nor, idx, groups }
  show(fig, meshes) {
    const gl = this.gl; this.drop(this.body); for (const o of this.things.values()) this.drop(o); this.things.clear(); this.fig = fig;
    this.body = this.buffers([[0, 3, gl.FLOAT, false, fig.pos], [1, 3, gl.FLOAT, false, fig.nor], [2, 2, gl.UNSIGNED_SHORT, true, fig.uv], [3, 1, gl.FLOAT, false, new Float32Array(fig.weld.length)]], fig.indices, gl.DYNAMIC_DRAW);
    for (const [k, m] of meshes) this.things.set(k, { ...this.buffers([[0, 3, gl.FLOAT, false, m.pos], [1, 3, gl.FLOAT, false, m.nor]], m.idx, gl.STATIC_DRAW), groups: m.groups });
  }
  paint(w) { const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, this.body.made[3]); gl.bufferSubData(gl.ARRAY_BUFFER, 0, w); }
  draw(view, tint) {
    const { gl, fig, body, canvas, mesh, depth, back, floor } = this, w = canvas.width, h = canvas.height; if (!w || !h || !body || gl.isContextLost()) return;
    const cam = camera(view, w / h), sun = light(view.yaw, view.target), props = fig.props(), I4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    for (const [i, d] of [[0, fig.pos], [1, fig.nor]]) { gl.bindBuffer(gl.ARRAY_BUFFER, body.made[i]); gl.bufferSubData(gl.ARRAY_BUFFER, 0, d); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb); gl.viewport(0, 0, 1024, 1024); gl.depthMask(true); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.clear(gl.DEPTH_BUFFER_BIT); gl.useProgram(depth.p); gl.uniformMatrix4fv(depth.u.uLVP, false, sun.vp);
    const each = (u, f) => { gl.uniformMatrix4fv(u.uM, false, I4); gl.bindVertexArray(body.vao); f(null, body); for (const [k, m] of props) { const o = this.things.get(k); if (!o) continue; gl.uniformMatrix4fv(u.uM, false, m); gl.bindVertexArray(o.vao); f(k, o); } };
    each(depth.u, (k, o) => gl.drawElements(gl.TRIANGLES, o.n, gl.UNSIGNED_SHORT, 0));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h); gl.clear(gl.DEPTH_BUFFER_BIT); gl.depthMask(false); gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(this.none); gl.useProgram(back.p); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.shadow); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.skin); gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.useProgram(floor.p); gl.uniformMatrix4fv(floor.u.uVP, false, cam.vp); gl.uniformMatrix4fv(floor.u.uLVP, false, sun.vp); gl.uniform3fv(floor.u.uMid, view.target); gl.uniform1i(floor.u.uShadow, 1); const sp = new Float32Array(32); (fig.h.shadows || []).slice(0, 8).forEach((x, i) => sp.set(x, 4 * i)); gl.uniform4fv(floor.u.uSpots, sp); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.disable(gl.BLEND); gl.depthMask(true);
    const u = mesh.u; gl.useProgram(mesh.p); gl.uniformMatrix4fv(u.uVP, false, cam.vp); gl.uniformMatrix4fv(u.uLVP, false, sun.vp); gl.uniform3fv(u.uEye, cam.eye); gl.uniform3fv(u.uKey, sun.dir); gl.uniform1f(u.uYaw, view.yaw); gl.uniform3fv(u.uTint, tint); gl.uniform1i(u.uSkin, 0); gl.uniform1i(u.uShadow, 1);
    each(u, (k, o) => { if (k === null) { gl.uniform1f(u.uBody, 1); gl.uniform1f(u.uRough, 0.42); gl.uniform1f(u.uMetal, 0); gl.drawElements(gl.TRIANGLES, o.n, gl.UNSIGNED_SHORT, 0); return; } gl.uniform1f(u.uBody, 0); let s = 0; for (const [n, c] of o.groups) { gl.uniform3fv(u.uColor, c.c); gl.uniform1f(u.uRough, c.rough); gl.uniform1f(u.uMetal, c.metal); gl.drawElements(gl.TRIANGLES, n, gl.UNSIGNED_SHORT, 2 * s); s += n; } });
    gl.bindVertexArray(null);
  }
}

const meshOf = (pack, h, at = '') => ({ pos: pack.get(at + 'positions'), nor: pack.get(at + 'normals'), idx: pack.get(at + 'indices'), groups: h.counts.map((n, i) => [n, surface(h.colors[i])]) });
// Everything one exercise needs, ready to draw. `get` loads a pack by name, so tests can read from disk.
export async function loadFigure(name, get = fetchPack) {
  const [clip, body] = await Promise.all([get(name), get('body')]), h = clip.h, names = [...new Set([h.prop, ...(h.pieces || []).map((p) => p[0])].filter(Boolean))], [rig, ...eq] = await Promise.all([get('rig-' + h.rig), ...names.map((n) => get('eq-' + n))]);
  const meshes = new Map(names.map((n, i) => [n, meshOf(eq[i], eq[i].h)])); if (h.set) meshes.set('set', meshOf(clip, h.set, 'set.'));
  (h.parts || []).forEach((p, i) => { const g = primitive(p); meshes.set(i, { ...g, groups: [[g.idx.length, surface(p[3])]] }); });
  return { fig: new Figure(clip, rig, body), meshes };
}
