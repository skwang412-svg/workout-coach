// Coach: turns pose landmarks into reps, sets and form cues.
// Pure logic, no page or camera code, so tests/ can run it in Node.
// Landmark numbers are MediaPipe's (11/12 shoulders, 13/14 elbows, 15/16 wrists,
// 23/24 hips, 25/26 knees, 27/28 ankles). Left is even offset 0, right is offset 1.

const JOINT = { elbow: [11, 13, 15], shoulder: [23, 11, 13], hip: [11, 23, 25], knee: [23, 25, 27] };
const NEEDS = { elbow: [11, 13, 15], shoulder: [23, 11, 13], hip: [11, 23, 25], knee: [23, 25, 27], hands: [11, 15] };
const VIS = 0.5;

function angle(a, b, c) {
  let d = 0, u = 0, v = 0;
  for (let i = 0; i < a.length; i++) {
    const p = a[i] - b[i], q = c[i] - b[i];
    d += p * q; u += p * p; v += q * q;
  }
  return Math.acos(Math.max(-1, Math.min(1, d / Math.sqrt(u * v || 1)))) * 180 / Math.PI;
}
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };

// Everything the trackers and cues look at, for one frame.
// n: 33 image landmarks (0..1, with visibility), W: 33 world landmarks (metres), w/h: frame size.
export function measure(n, W, w, h) {
  const px = (i) => [n[i].x * w, n[i].y * h];
  const wd = (i) => [W[i].x, W[i].y, W[i].z];
  const m = { vis: (i) => n[i].visibility ?? 1 };
  for (const [name, t] of Object.entries(JOINT)) {
    m[name] = [0, 1].map((o) => {
      const two = angle(...t.map((i) => px(i + o))), three = angle(...t.map((i) => wd(i + o)));
      return { two, three, mix: (two + three) / 2, vis: Math.min(...t.map((i) => m.vis(i + o))) };
    });
  }
  const mid = (f, a, b) => f(a).map((v, k) => (v + f(b)[k]) / 2);
  const S = mid(wd, 11, 12), H = mid(wd, 23, 24);
  const len = Math.hypot(S[0] - H[0], S[1] - H[1], S[2] - H[2]) || 1;
  m.torso = Math.acos(Math.max(-1, Math.min(1, (H[1] - S[1]) / len))) * 180 / Math.PI; // 0 upright, 90 lying
  m.spine = [(S[0] - H[0]) / len, (S[1] - H[1]) / len, (S[2] - H[2]) / len];
  // The body's own left-right axis, so leaning sideways and knees caving read the same from any camera angle.
  const hx = W[23].x - W[24].x, hz = W[23].z - W[24].z, hl = Math.hypot(hx, hz) || 1, across = (a, b) => ((W[a].x - W[b].x) * hx + (W[a].z - W[b].z) * hz) / hl;
  m.lean = Math.asin(Math.max(-1, Math.min(1, (m.spine[0] * hx + m.spine[2] * hz) / hl))) * 180 / Math.PI; // sideways, 0 is centered
  const y = (a, b) => Math.atan2(Math.abs(W[a].z - W[b].z), Math.abs(W[a].x - W[b].x)) * 180 / Math.PI;
  m.yaw = (y(11, 12) + y(23, 24)) / 2;                   // 0 facing the camera, 90 side on
  m.kneeSpread = across(25, 26) / (Math.abs(across(27, 28)) || 1e-6);
  const s = mid(px, 11, 12), hp = mid(px, 23, 24);
  m.torsoPx = Math.hypot(s[0] - hp[0], s[1] - hp[1]);
  const dist = (a, b) => Math.hypot(px(a)[0] - px(b)[0], px(a)[1] - px(b)[1]);
  const dist3 = (a, b) => Math.hypot(...wd(a).map((v, k) => v - wd(b)[k]));
  m.facing = dist(11, 12) / (m.torsoPx || 1);            // large when facing the camera
  m.kneeGap = dist(25, 26) / (dist(27, 28) || 1);        // below ~0.7 while squatting: knees caving
  m.stance = dist(27, 28) / (dist(11, 12) || 1);
  // Heel height against the toes for the nearer foot, as a share of shin length. Only steady side on.
  { const o = m.vis(29) + m.vis(31) >= m.vis(30) + m.vis(32) ? 0 : 1, sh = dist(25 + o, 27 + o) || 1; m.heel = Math.min(m.vis(29 + o), m.vis(31 + o)) > 0.45 ? (px(31 + o)[1] - px(29 + o)[1]) / sh : null; m.foot = o; }
  m.handsApart = dist3(15, 16);
  m.hands = dist3(15, 16) / (dist3(11, 12) || 1);
  m.handsUp = [0, 1].map((o) => n[15 + o].y < n[11 + o].y);
  m.armUp = [0, 1].map((o) => n[15 + o].y < n[13 + o].y);        // hand above elbow
  m.up = (a, b) => W[b].y - W[a].y;                      // how far point a is above point b, in metres
  m.torsoLen = len;
  m.chinOver = n[0].y < (n[15].y + n[16].y) / 2;
  m.y = { hip: hp[1], shoulder: s[1], wrist: mid(px, 15, 16)[1] };
  // Hips above (-) or below (+) the shoulder-to-ankle line, as a share of its length. Side views only.
  m.sag = [0, 1].map((o) => {
    const a = px(11 + o), b = px(23 + o), c = px(27 + o), dx = c[0] - a[0], L = Math.hypot(dx, c[1] - a[1]) || 1;
    if (Math.abs(dx) < 0.6 * L || L < 2.2 * dist(11, 12) || m.hip[o].three > 163) return null;
    return (b[1] - (a[1] + (c[1] - a[1]) * (b[0] - a[0]) / dx)) / L;
  });
  return m;
}

const pick = (m, joint) => (m[joint][0].vis >= m[joint][1].vis ? 0 : 1);

// Tracker table.
//   sig/src/side: which joint angle to follow. rest -> peak: the angle at the start and at full range.
//   lower: which half is the lowering half ('out' = rest to peak, 'back' = peak to rest).
//   valid(m): is the body in this exercise's position at all.
//   cues: checked while the rep is under way; `when(m, c)` true for a few frames in a row trips one.
const upright = (m) => m.torso < 62;
const lying = (m) => m.torso > 55;
const CUES = {
  chest: { say: 'Chest up.', tip: 'Keep your chest up instead of folding forward', when: (m, c) => c.p > 0.4 && m.torso > 54 },
  fold: { say: "Don't bend at the waist. Bend your knees and sit down.", tip: 'Start by bending your knees, not your waist', hold: 280, any: true, when: (m, c) => c.p < 0.4 && m.torso > 48 },
  tilt: { say: "You're leaning to one side. Stay centered.", tip: 'Keep your weight even on both sides', hold: 200, any: true, when: (m, c) => c.base && Math.abs(m.lean - c.base.lean) > 13 && Math.abs(m.lean) > 9 },
  heels: { say: 'Keep your heels down.', tip: 'Keep your heels on the floor', hold: 200, when: (m, c) => m.yaw > 55 && m.heel != null && c.base?.heel != null && c.base.foot === m.foot && m.heel - c.base.heel > 0.16 },
  onKnees: { say: 'Lift your knees off the floor.', tip: 'Keep your legs straight, knees off the floor', hold: 400, when: (m) => { const k = m.knee[pick(m, 'knee')]; return k.vis > 0.5 && k.mix < 128; } },
  kneesIn: { say: 'Push your knees out.', tip: 'Push your knees out over your toes', when: (m, c) => c.p > 0.45 && c.base && (m.yaw < 35 ? m.kneeGap < 0.92 * Math.min(0.95, c.base.kneeGap) : m.kneeSpread < 0.5) },
  tall: { say: 'Keep your torso tall.', tip: 'Keep your torso tall', when: (m, c) => c.p > 0.3 && m.torso > 38 },
  softKnees: { say: 'Less knee bend. Push your hips back.', tip: 'Hinge at the hips instead of squatting', when: (m, c) => c.p > 0.5 && Math.min(m.knee[0].three, m.knee[1].three) < 120 },
  sag: { say: 'Hips are sagging. Tighten your stomach.', tip: 'Tighten your stomach so your hips do not sag', when: (m) => { const o = pick(m, 'hip'); return m.sag[o] != null && m.sag[o] > 0.06; } },
  pike: { say: 'Lower your hips.', tip: 'Keep your hips in line with your shoulders', when: (m) => { const o = pick(m, 'hip'); return m.sag[o] != null && m.sag[o] < -0.155; } },
  flare: { say: 'Tuck your elbows in.', tip: 'Tuck your elbows in, about 45 degrees from your body', when: (m, c) => c.p > 0.7 && c.sideVal(m, 'shoulder', 'three') > 68 },
  leanBack: { say: "Don't lean back. Brace your stomach.", tip: 'Brace your stomach and avoid leaning back', when: (m, c) => m.torso > 13 && c.restSpine && angle(m.spine, [0, 0, 0], c.restSpine) > 13 },
  uneven: { say: 'Even out both arms.', tip: 'Move both arms together', when: (m, c) => { const [a, b] = m[c.t.sig]; return m.yaw < 28 && a.vis > 0.7 && b.vis > 0.7 && Math.abs(a[c.t.src] - b[c.t.src]) > (c.t.sig === 'elbow' ? 42 : 28); } },
  elbowsDrift: { say: 'Pin your elbows to your sides.', tip: 'Keep your elbows pinned to your sides', when: (m, c) => c.p > 0.5 && c.sideVal(m, 'shoulder', 'three') > 50 },
  swing: { say: "Don't swing. Slow it down.", tip: 'Keep your body still instead of swinging', when: (m, c) => c.restSpine && angle(m.spine, [0, 0, 0], c.restSpine) > 17 },
  standingUp: { say: 'Stay bent over.', tip: 'Stay bent over at the hips', when: (m) => m.torso < 33 },
  tooHigh: { say: 'Stop at shoulder height.', tip: 'Stop at shoulder height', when: (m, c) => c.sideVal(m, 'shoulder', 'three') > 114 },
  bentArms: { say: 'Straighten your arms a little.', tip: 'Keep only a slight bend in your elbows', when: (m, c) => c.p > 0.7 && c.sideVal(m, 'elbow', 'three') < 120 },
  elbowsDrop: { say: 'Keep your elbows pointing up.', tip: 'Keep your elbows pointing at the ceiling', when: (m, c) => c.sideVal(m, 'shoulder', 'three') < 130 },
  kip: { say: 'Stop the leg swing.', tip: 'Keep your legs still', when: (m) => Math.max(m.hip[0].vis, m.hip[1].vis) > 0.6 && m.hip[pick(m, 'hip')].three < 128 },
};
const T = {
  squat: { blind: "a rounded back or how your weight sits on your feet. Facing me I see knees caving best; side on I see heels and forward lean best", sig: 'knee', src: 'three', side: 'both', rest: 148, peak: 102, lower: 'out', travel: 'hip', valid: (m) => m.torso < 95, cues: ['kneesIn', 'chest', 'fold', 'tilt', 'heels'], short: 'Go a little deeper.', lock: 'Stand all the way up.', view: 'Face the camera or stand side on, with your whole body in view.' },
  lunge: { blind: "a rounded back, or your front knee drifting inward", sig: 'knee', src: 'three', side: 'min', rest: 135, peak: 105, lower: 'out', travel: 'hip', valid: (m) => m.torso < 80, cues: ['tall', 'tilt'], short: 'Drop your back knee lower.', view: 'Stand side on, with your whole body in view.' },
  hinge: { blind: "a rounded back, so watch that yourself", sig: 'hip', src: 'three', side: 'both', rest: 150, peak: 105, lower: 'out', cues: ['softKnees', 'tilt'], valid: () => true, short: 'Push your hips further back.', lock: 'Stand tall at the top.', view: 'Stand side on, with your whole body in view.' },
  bridge: { blind: "foot pressure or an arched lower back", smooth: 220, sig: 'hip', src: 'mix', side: 'best', rest: 152, peak: 166, lower: 'back', cues: [], valid: lying, short: 'Lift your hips higher.', view: 'Lie side on to the camera, phone low to the ground.' },
  pushup: { blind: "your neck or hand position", sig: 'elbow', src: 'mix', side: 'best', rest: 146, peak: 96, lower: 'out', cues: ['sag', 'pike', 'flare', 'onKnees'], valid: lying, short: 'Go lower.', lock: 'Lock your arms out at the top.', view: 'Set up side on, phone low to the ground.' },
  floorpress: { blind: "your wrists or shoulder blades, and elbow flare is only an estimate", sig: 'elbow', src: 'mix', side: 'best', rest: 142, peak: 103, lower: 'out', cues: ['flare'], valid: lying, short: 'Lower your elbows to the floor.', lock: 'Press all the way up.', view: 'Lie side on to the camera, phone low to the ground.' },
  press: { blind: "an arched lower back or your wrists", sig: 'elbow', src: 'mix', side: 'both', rest: 98, peak: 142, lower: 'back', travel: 'wrist', cues: ['leanBack', 'uneven', 'tilt'], valid: (m) => upright(m) && (m.armUp[0] || m.armUp[1]), short: 'Press all the way up.', lock: 'Bring the weights down to your shoulders.', view: 'Face the camera, with your hands in view when they are overhead.' },
  pullup: { blind: "your grip or shoulder blades", sig: 'elbow', src: 'mix', side: 'both', rest: 142, peak: 78, lower: 'back', travel: 'shoulder', cues: ['kip', 'uneven'], valid: (m) => m.handsUp[0] || m.handsUp[1], short: 'Chin over the bar.', lock: 'Straighten your arms at the bottom.', view: 'Face the camera or face away, with the bar and your hips in view.' },
  row: { blind: "a rounded back, so watch that yourself", sig: 'elbow', src: 'mix', side: 'best', rest: 142, peak: 100, lower: 'back', cues: ['standingUp'], valid: (m) => m.torso > 18, short: 'Pull higher, to your ribs.', lock: 'Let your arms straighten at the bottom.', view: 'Stand side on, working arm nearest the camera.' },
  curl: { blind: "your wrists or grip", sig: 'elbow', src: 'mix', side: 'both', rest: 138, peak: 85, lower: 'back', cues: ['elbowsDrift', 'swing', 'uneven', 'tilt'], valid: upright, short: 'Curl all the way up.', lock: 'Straighten your arms at the bottom.', view: 'Face the camera or turn slightly, hips to head in view.' },
  curl1: { blind: "your wrists or grip", sig: 'elbow', src: 'mix', side: 'min', rest: 134, peak: 85, lower: 'back', cues: ['swing', 'tilt'], valid: upright, short: 'Curl all the way up.', lock: 'Straighten your arm at the bottom.', view: 'Face the camera, hips to head in view. Every arm counts as a rep.' },
  lateral: { blind: "your wrists or shrugged shoulders", sig: 'shoulder', src: 'three', side: 'both', rest: 38, peak: 74, lower: 'back', cues: ['tooHigh', 'bentArms', 'uneven', 'swing'], valid: upright, short: 'Lift to shoulder height.', view: 'Face the camera, with both hands in view at the sides.' },
  frontraise: { blind: "your wrists or shrugged shoulders", sig: 'shoulder', src: 'three', side: 'both', rest: 38, peak: 74, lower: 'back', cues: ['swing', 'uneven', 'tilt'], valid: upright, short: 'Lift to shoulder height.', view: 'Turn slightly to the side, hips to head in view.' },
  upright: { blind: "your wrists or shrugged shoulders", sig: 'shoulder', src: 'three', side: 'both', rest: 38, peak: 82, lower: 'back', cues: ['swing', 'uneven', 'tilt'], valid: upright, short: 'Pull your elbows up to shoulder height.', view: 'Face the camera, hips to head in view.' },
  triceps: { blind: "your lower back or wrists", needs: [11, 13], sig: 'elbow', src: 'mix', side: 'both', rest: 138, peak: 98, lower: 'out', cues: ['elbowsDrop', 'uneven'], valid: (m) => upright(m) && Math.max(m.shoulder[0].three, m.shoulder[1].three) > 100, short: 'Lower the weight further behind your head.', lock: 'Straighten your arms at the top.', view: 'Turn slightly to the side, with your hands in view overhead.' },
  pullapart: { blind: "your shoulder blades", sig: 'hands', side: 'best', rest: 1.8, peak: 2.7, lower: 'back', cues: ['swing'], valid: upright, short: 'Pull the band wider.', view: 'Face the camera, with both hands in view when they are wide.' },
  situp: { blind: "your neck or lower back", sig: 'hip', src: 'mix', side: 'best', rest: 122, peak: 78, lower: 'back', cues: [], valid: () => true, short: 'Come all the way up.', view: 'Lie side on to the camera, phone low to the ground.' },
  plank: { blind: "your neck or shoulder position", hold: true, sig: 'hip', src: 'mix', side: 'best', cues: ['sag', 'pike'], valid: (m) => lying(m) && m.hip[pick(m, 'hip')].mix > 135 && m.knee[pick(m, 'knee')].mix > 130, view: 'Set up side on, phone low to the ground.' },
};
// What the live graph plots, in inches: [title, fn(m, side) -> metres]. side is 0, 1 or null for the average of both.
const lr = (a, b) => (m, o) => (o == null ? (m.up(a, b) + m.up(a + 1, b + 1)) / 2 : m.up(a + o, b + o));
const GRAPH = {
  hand: ['Hands vs shoulders', lr(15, 11)], hip: ['Hip height', lr(23, 27)], chest: ['Chest vs hands', lr(11, 15)], torso: ['Shoulders vs hips', lr(11, 23)], bridge: ['Hips vs shoulders', lr(23, 11)],
  wide: ['Hands apart', (m) => m.handsApart],
};
const PLOT = { squat: 'hip', lunge: 'hip', hinge: 'torso', bridge: 'bridge', pushup: 'chest', pullup: 'chest', situp: 'torso', pullapart: 'wide' };
export const TRACKERS = T;
export const CUE_TEXT = CUES;

const PARTS = { 11: 'shoulders', 12: 'shoulders', 13: 'arms', 14: 'arms', 15: 'hands', 16: 'hands', 23: 'hips', 24: 'hips', 25: 'knees', 26: 'knees', 27: 'feet', 28: 'feet' };

export class Coach {
  // kind: a key of TRACKERS. target: reps, or seconds for a hold. heightIn: the person's height in inches.
  constructor(kind, { target = 10, heightIn = 0, switchAt = 0, perSide = false } = {}) {
    this.t = T[kind]; this.kind = kind; this.target = target; this.heightIn = heightIn; this.switchAt = switchAt; this.idleMs = perSide ? 15000 : 9000;
    this.phase = 'find'; // find -> go -> done
    this.reps = 0; this.held = 0; this.faults = {}; this.log = []; this.shorts = 0;
    this.p = 0; this.sig = null; this.trail = []; this.out = false; this.peakP = 0; this.valley = 1; this.low = 0;
    this.lastT = null; this.readyFor = 0; this.lostFor = 0; this.badFor = 0; this.lastMove = 0;
    this.trip = {}; this.repFaults = new Set(); this.spoke = {}; this.lastSpeak = -1e9; this.restSpine = null;
    this.torsoPx = 0; this.fastLow = 0; this.praised = 0; this.hi = 0; this.small = 0; this.base = null; this.worst = 0;
    this.trace = []; this.live = { phase: 'rest', sec: 0 }; this.v = 0; this.h = null; this.plot = GRAPH[PLOT[kind] || 'hand'];
  }

  sideVal(m, joint, src) {
    const [a, b] = m[joint];
    if (a.vis > VIS && b.vis > VIS) return (a[src] + b[src]) / 2;
    return (a.vis >= b.vis ? a : b)[src];
  }

  raw(m) {
    const t = this.t;
    if (t.sig === 'hands') return m.hands;
    const [a, b] = m[t.sig];
    if (t.side === 'both' && a.vis > VIS && b.vis > VIS) return (a[t.src] + b[t.src]) / 2;
    if (t.side === 'min' && a.vis > 0.35 && b.vis > 0.35) return Math.min(a[t.src], b[t.src]);
    // Best side, but keep the side we started on unless the other is clearly better seen.
    if (this.side == null || m[t.sig][1 - this.side].vis > m[t.sig][this.side].vis + 0.25) this.side = a.vis >= b.vis ? 0 : 1;
    return m[t.sig][this.side][t.src];
  }

  // Is enough of the body in view? Returns null when fine, or the part that is missing.
  missing(m) {
    const need = this.t.needs || NEEDS[this.t.sig], bad = (o) => need.filter((i) => m.vis(i + o) < VIS);
    const L = bad(0), R = bad(1);
    const both = this.t.sig === 'hands';
    if (both ? !L.length && !R.length : !L.length || !R.length) return null;
    const miss = both ? [...L, ...R] : L.length <= R.length ? L : R;
    return PARTS[miss[miss.length - 1]];
  }

  cue(ev, key, text, t, gap = 5000) {
    if (t - (this.spoke[key] ?? -1e9) < gap || t - this.lastSpeak < 1900) return;
    this.spoke[key] = t; this.lastSpeak = t;
    ev.push({ type: 'cue', key, text });
  }

  // One camera frame. n and W are null when nobody is seen. t is in milliseconds. Returns events.
  feed(n, W, w, h, t) {
    const ev = [];
    if (this.phase === 'done') return ev;
    const dt = this.lastT == null ? 33 : Math.min(250, t - this.lastT);
    this.lastT = t;
    const m = n && measure(n, W, w, h), miss = m ? this.missing(m) : 'you';
    if (miss) {
      this.lostFor += dt; this.readyFor = 0;
      if (this.lostFor > 700) this.status = miss === 'you' ? "I can't see you yet. Step into view." : `I can't see your ${miss}. Move back or tilt the phone.`;
      if (this.phase === 'go' && this.lostFor > 5000 && this.done()) this.finish(ev, t);
      return ev;
    }
    this.lostFor = 0;
    this.m = m;
    const x = this.raw(m), a = 1 - Math.exp(-dt / (this.t.smooth || 70));
    this.sig = this.sig == null ? x : this.sig + a * (x - this.sig);
    const ok = this.t.valid(m);
    this.badFor = ok ? 0 : this.badFor + dt;
    if (this.t.hold) return this.feedHold(ev, m, ok, dt, t);

    const { rest, peak } = this.t;
    this.p = (this.sig - rest) / (peak - rest);

    if (this.phase === 'find') {
      this.status = 'Get into the starting position.';
      this.readyFor = ok && this.p < 0.3 ? this.readyFor + dt : 0;
      if (this.readyFor > 600) {
        this.phase = 'go'; this.status = ''; this.low = this.p; this.lastMove = t; this.restSpine = m.spine; this.torsoPx = m.torsoPx; this.hi = this.p; this.setBase(m, 1);
        ev.push({ type: 'ready' });
      }
      return ev;
    }

    if (this.badFor > 500) {
      this.out = false; this.low = 0;
      this.status = 'Get back into position.';
      if (this.badFor > 3000 && this.done()) this.finish(ev, t);
      return ev;
    }
    this.status = '';
    this.step(ev, m, t, dt);
    this.record(m, t, dt);
    if (this.phase === 'go' && !this.out && this.done()) {
      const idle = t - this.lastMove;
      if (idle > (this.reps >= this.target ? 3500 : this.idleMs)) this.finish(ev, t);
    }
    return ev;
  }

  // What this person's own good starting position looks like. Faults are judged against it.
  setBase(m, k) {
    const b = this.base ??= { lean: m.lean, kneeGap: m.kneeGap, heel: m.heel, foot: m.foot };
    b.lean += k * (m.lean - b.lean); b.kneeGap += k * (m.kneeGap - b.kneeGap);
    if (m.foot !== b.foot || b.heel == null) { b.foot = m.foot; b.heel = m.heel; } else if (m.heel != null) b.heel += k * (m.heel - b.heel);
  }

  check(ev, m, t, dt, keys) {
    for (const key of keys) {
      const c = CUES[key];
      this.trip[key] = c.when(m, this) ? (this.trip[key] || 0) + dt : 0;
      if (this.trip[key] > (c.hold || 130)) {
        if (this.out) this.repFaults.add(key); else if (this.trip[key] - dt <= (c.hold || 130)) { this.fault(key); this.carry = key; }
        this.cue(ev, key, c.say, t);
      }
    }
  }

  step(ev, m, t, dt) {
    const p = this.p;
    if (!this.out) {
      if (p < this.low) { this.low = p; this.hi = p; }
      if (p > this.hi) this.hi = p;
      // Went down a little and came straight back: too shallow to be a rep, but worth saying.
      if (((this.hi > 0.18 && this.hi - this.low > 0.25) || (this.hi > (this.t.sig === 'knee' ? -0.15 : 0) && this.hi - this.low > 0.45)) && p < this.hi - 0.15 && p < 0.25) { this.tooShort(ev, t); this.low = this.hi = p; this.lastMove = t; }
      this.check(ev, m, t, dt, this.t.cues.filter((k) => CUES[k].any));
      if (p < 0.1 || !this.trail) this.trail = [];
      this.trail.push({ t, p });
      if (p < 0.15) { this.restSpine = this.restSpine ? this.restSpine.map((v, i) => v + 0.05 * (m.spine[i] - v)) : m.spine; if (m.torso < 60) this.torsoPx = Math.max(this.torsoPx * 0.999, m.torsoPx); if (this.t.travel) { const y = m.y[this.t.travel]; this.yLo = Math.min(this.yLo ?? y, y); this.yHi = Math.max(this.yHi ?? y, y); } }
      if (p < 0.05 && !this.t.cues.some((k) => this.trip[k] > 0)) this.setBase(m, 0.05);
      if (p > 0.4) { if (this.reps && this.low > 0.1 && this.t.lock) { this.fault('lock'); this.cue(ev, 'lock', this.t.lock, t); } this.begin(t); }
      return;
    }
    if (p > this.peakP) { this.peakP = p; this.peakT = t; this.valley = p; this.yPeak = this.t.travel && m.y[this.t.travel]; }
    this.trail.push({ t, p });
    this.valley = Math.min(this.valley, p);
    this.check(ev, m, t, dt, this.t.cues);
    this.worst = Math.max(this.worst, m.torso);
    // Turning back early: say it now, not after the rep.
    if (!this.told && this.peakP < 0.9 && p < this.peakP - 0.12) { this.told = true; this.cue(ev, 'short', this.t.short + (this.peakP < 0.7 ? " That one didn't count." : ''), t, 3500); }
    if (p < 0.25) this.end(ev, t, false);
    else if (p - this.valley > 0.35 && this.peakP - this.valley > 0.4) { this.end(ev, t, true); this.trail = [{ t, p }]; this.begin(t); }
  }

  begin(t) {
    this.out = true; this.t0 = t; this.peakP = 0; this.peakT = t; this.valley = 1; this.repFaults = new Set(this.carry ? [this.carry] : []); this.carry = null; this.told = false; this.worst = 0;
  }

  end(ev, t, noReturn) {
    this.out = false; this.low = this.hi = this.p; this.lastMove = t;
    const T0 = this.t0, dur = t - T0;
    if (dur < 350 && !(this.told && this.peakP < 0.7)) return; // a jolt, not a rep; one already called out still goes on the list
    if (this.peakP < 0.7) {                                  // did not get far enough to count
      this.tooShort(ev, t);
      return;
    }
    const near = this.trail.filter((q) => q.p >= 0.9 * this.peakP);
    const down = this.t.lower === 'out' ? near[0].t - this.trail[0].t : t - near[near.length - 1].t;
    let travel = null;
    if (this.t.travel && this.heightIn && this.torsoPx && this.yLo != null) travel = Math.max(Math.abs(this.yPeak - this.yLo), Math.abs(this.yPeak - this.yHi)) / this.torsoPx * 0.29 * this.heightIn;
    this.yLo = this.yHi = null;
    const first = this.log.slice(0, 3).map((r) => r.travel).filter((v) => v != null);
    if (travel != null && this.reps >= 4 && first.length === 3 && travel < 0.7 * median(first)) { if (++this.small >= 2) this.repFaults.add('shrink'); } else this.small = 0;
    if (this.peakP < 0.93) this.repFaults.add('short');
    if (noReturn && this.t.lock) this.repFaults.add('lock');
    if (dur < 650) this.repFaults.add('fast');
    this.fastLow = down < 240 ? this.fastLow + 1 : 0;
    if (this.fastLow >= 2) this.repFaults.add('fast');
    this.reps++;
    const f = [...this.repFaults];
    f.forEach((k) => this.fault(k));
    this.log.push({ t: T0, end: t, top: this.peakT, peak: this.peakP, travel, faults: f, at: this.t.src && this.t.sig !== 'hands' ? this.t.rest + this.peakP * (this.t.peak - this.t.rest) : null, torso: this.worst, sec: (t - this.trail[0].t) / 1000 });
    ev.push({ type: 'rep', n: this.reps, faults: f, travel });
    if (f.includes('short')) this.cue(ev, 'short', this.t.short, t);
    else if (f.includes('lock')) this.cue(ev, 'lock', this.t.lock, t);
    else if (f.includes('shrink')) this.cue(ev, 'shrink', 'Reps are getting shorter. Use the full range.', t);
    else if (f.includes('fast')) this.cue(ev, 'fast', dur < 650 ? 'Slow down. Control each rep.' : 'Slower on the way down.', t);
    if (this.switchAt && this.reps === this.switchAt) { this.lastSpeak = -1e9; this.cue(ev, 'switch', 'Switch sides.', t); }
    else if (this.reps === this.target) { this.lastSpeak = -1e9; this.cue(ev, 'target', `That's ${this.target}.`, t); }
    else if (this.target - this.reps === 2 && this.target > 5) this.cue(ev, 'two', 'Two more.', t);
    else if (!f.length && this.reps - this.praised >= 4) { this.praised = this.reps; this.cue(ev, 'good', 'Good reps.', t, 9000); }
  }

  // The names of the two moving halves of a rep, in the order they happen: a curl lifts first, a squat lowers first.
  get order() { return this.t.lower === 'out' ? ['lower', 'hold', 'lift'] : ['lift', 'hold', 'lower']; }

  // One point of the live graph, with a first guess at the phase from which way the body is moving.
  record(m, t, dt) {
    const side = this.t.side === 'best' && this.t.sig !== 'hands' ? this.side ?? 0 : null;
    let y = this.kind === 'curl1' ? Math.max(m.up(15, 11), m.up(16, 12)) : this.plot[1](m, side);
    this.scale = this.heightIn && m.torsoLen ? (this.scale ? this.scale + 0.02 * (0.288 * this.heightIn / m.torsoLen - this.scale) : 0.288 * this.heightIn / m.torsoLen) : 39.37;
    y *= this.scale; this.h = this.h == null ? y : this.h + (1 - Math.exp(-dt / 70)) * (y - this.h);
    const last = this.trace[this.trace.length - 1], v = last ? (this.p - last.p) / (dt / 1000) : 0;
    this.v += (1 - Math.exp(-dt / 90)) * (v - this.v);
    const [a, , b] = this.order, ph = this.v > 0.3 && this.p > this.low + 0.12 ? a : this.v < -0.3 && this.p > 0 ? b : this.p > 0.6 ? 'hold' : 'rest';
    if (ph !== this.live.phase) this.live = { phase: ph, since: t, sec: 0 };
    this.live.sec = (t - (this.live.since ?? t)) / 1000;
    this.trace.push({ t, p: this.p, h: this.h, ph });
  }

  // Lift, hold and lowering time for each rep, in seconds, read back from the recorded curve.
  repTimes() {
    const tr = this.trace, L = this.log, out = [];
    let i = 0;
    for (let k = 0; k < L.length; k++) {
      const done = L[k].times?.final; if (done) { out.push(L[k].times); i = L[k].times.i1; continue; }
      const stop = L[k + 1] ? L[k + 1].top : Infinity; let pk = -1;
      for (let j = i; j < tr.length && tr[j].t <= L[k].end; j++) if (tr[j].t >= L[k].t - 50 && (pk < 0 || tr[j].p > tr[pk].p)) pk = j;
      if (pk < 0) { out.push({ lift: 0, hold: 0, lower: 0, t0: 0, t1: 0, i1: i }); continue; }
      // Timed on the plotted height, turned so that the far end of the rep is always the top.
      let low = pk; for (let j = i; j < pk; j++) if (tr[j].p < tr[low].p) low = j;
      const up = tr[pk].h < tr[low].h ? -1 : 1, g = (j) => tr[j].h * up, P = g(pk);
      let lo0 = P, lo1 = P, z = pk;
      for (let j = i; j < pk; j++) lo0 = Math.min(lo0, g(j));
      for (; z < tr.length && tr[z].t < stop; z++) lo1 = Math.min(lo1, g(z));
      // Time from 20% to 80% of the way is the steady middle of the move; the whole move is that divided by 0.45.
      const cross = (from, to, dir, lv) => { for (let j = from; j !== to; j += dir) if (g(j) <= lv) { const q = j === from ? j : j - dir, f = g(q) === g(j) ? 0 : (g(q) - lv) / (g(q) - g(j)); return tr[q].t + f * (tr[j].t - tr[q].t); } return tr[to].t; };
      const side = (to, dir, lo) => { const u = cross(pk, to, dir, P - 0.2 * (P - lo)), d = cross(pk, to, dir, P - 0.8 * (P - lo)), full = Math.abs(d - u) / 0.45, m = (u + d) / 2; return [m + dir * full / 2, m - dir * full / 2]; };
      const end = Math.min(z, tr.length) - 1; let [a, h0] = side(i, -1, lo0), [b, h1] = side(end, 1, lo1);
      a = Math.max(a, tr[i].t); b = Math.min(b, tr[end].t);
      if (h0 > h1) h0 = h1 = (h0 + h1) / 2;
      const [n0, , n1] = this.order; let i1 = i;
      for (let j = i; j < z && j < tr.length; j++) { const q = tr[j].t; if (q <= b) i1 = j; if (q <= b || tr[j].ph !== n0) tr[j].ph = q < a ? 'rest' : q < h0 ? n0 : q <= h1 ? 'hold' : q <= b ? n1 : 'rest'; }
      const r = { [n0]: Math.max(0, h0 - a) / 1000, hold: (h1 - h0) / 1000, [n1]: Math.max(0, b - h1) / 1000, t0: a, t1: b, i1, final: k < L.length - 1 };
      L[k].times = r; out.push(r); i = i1;
    }
    return out;
  }

  tooShort(ev, t) { this.shorts++; this.fault('short'); this.cue(ev, 'short', `${this.t.short} That one didn't count.`, t, 3500); ev.push({ type: 'short' }); }

  feedHold(ev, m, ok, dt, t) {
    if (this.phase === 'find') {
      this.status = 'Get into the hold.';
      this.readyFor = ok ? this.readyFor + dt : 0;
      if (this.readyFor > 800) { this.phase = 'go'; ev.push({ type: 'ready' }); }
      return ev;
    }
    if (this.badFor > 400) {
      this.status = 'Hold broken. Get back in position.';
      if (this.badFor > 3000) this.finish(ev, t);
      return ev;
    }
    this.status = '';
    const before = Math.floor(this.held / 1000);
    this.held += dt;
    for (const key of this.t.cues) {
      this.trip[key] = CUES[key].when(m, this) ? (this.trip[key] || 0) + dt : 0;
      if (this.trip[key] > 600) { if (this.trip[key] - dt <= 600) this.fault(key); this.cue(ev, key, CUES[key].say, t); }
    }
    const now = Math.floor(this.held / 1000), left = this.target - now;
    if (now !== before) {
      ev.push({ type: 'second', n: now });
      if (left === 10) { this.lastSpeak = -1e9; this.cue(ev, 'ten', 'Ten seconds left.', t); }
      if (left <= 0) this.finish(ev, t);
    }
    return ev;
  }

  fault(k) { this.faults[k] = (this.faults[k] || 0) + 1; }
  done() { return this.t.hold ? this.held > 0 : this.reps > 0; }

  finish(ev, t) {
    if (this.phase === 'done') return;
    this.phase = 'done';
    // Setting the weights down looks like one last rep. Drop it when the target was met and it came late.
    if (['squat', 'hinge', 'lunge'].includes(this.kind) && this.log.length > 3 && this.reps > this.target) {
      const L = this.log, gaps = L.slice(1, -1).map((r, i) => r.t - L[i].end), last = L[L.length - 1].t - L[L.length - 2].end;
      if (last > Math.max(2500, 2.5 * median(gaps))) { L.pop(); this.reps--; }
    }
    ev.push({ type: 'end', ...this.summary() });
  }
  stop(t) { const ev = []; this.finish(ev, t ?? this.lastT ?? 0); return ev; }

  // The numbers behind the feedback, so a missed fault can be traced.
  saw() {
    if (this.t.hold || !this.log.length) return '';
    const g = (k) => this.log.map((r) => r[k]).filter((v) => v != null), out = [], j = { knee: 'knee', elbow: 'elbow', hip: 'hip', shoulder: 'arm raise' }[this.t.sig];
    if (j && g('at').length) out.push(`${j} angle ${Math.round(median(g('at')))}°`);
    if (['squat', 'lunge', 'hinge', 'row', 'curl', 'press'].includes(this.kind)) out.push(`most forward lean ${Math.round(Math.max(...g('torso')))}°`);
    out.push(`${median(g('sec')).toFixed(1)} seconds a rep`);
    return out.join(', ');
  }

  summary() {
    const tr = this.log.map((r) => r.travel).filter((v) => v != null);
    return {
      reps: this.t.hold ? Math.floor(this.held / 1000) : this.reps,
      clean: this.log.filter((r) => !r.faults.length).length,
      shorts: this.shorts, saw: this.saw(), tempo: this.t.hold ? [] : this.repTimes().map((r) => [r.lift, r.hold, r.lower].map((v) => Math.round(v * 10) / 10)),
      faults: { ...this.faults }, travel: tr.length ? Math.round(median(tr) * 10) / 10 : null,
    };
  }
}

// Everything to fix from a set, worst first, in words.
export function problems(kind, faults) {
  const t = T[kind] || {}, say = { short: t.short, lock: t.lock, shrink: 'Keep the full range on every rep.', fast: 'Slow down and control each rep.' };
  return Object.entries(faults || {}).sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ n, text: say[k] || (CUES[k] ? CUES[k].tip + '.' : '') })).filter((x) => x.text);
}

// The one thing to fix next set, from a set's faults.
export function tipFor(kind, faults, reps) {
  const top = Object.entries(faults || {}).sort((a, b) => b[1] - a[1])[0];
  if (!top) return '';
  const t = T[kind] || {};
  if (top[0] === 'short') return t.short || '';
  if (top[0] === 'lock') return t.lock || '';
  if (top[0] === 'shrink') return 'Keep the full range on every rep.';
  if (top[0] === 'fast') return 'Lower the weight more slowly.';
  return (CUES[top[0]]?.tip || '') + '.';
}
