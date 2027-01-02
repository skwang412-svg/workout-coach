// Planner: picks today's exercises for the time available, and the weight and reps for each.
// Pure logic, no page code, so tests/ can run it in Node.
import { EXERCISES } from './exercises.js';

export const BY_ID = Object.fromEntries(EXERCISES.map((e) => [e.id, e]));
export const BANDS = ['Light', 'Medium', 'Heavy', 'Extra heavy'];
const DAY = 864e5;

// Movement types: how much each matters, whether it is a big lift, what else it tires out, and its order in a session.
export const PATTERNS = {
  squat: { label: 'Legs, squat', w: 3, big: 1, ties: ['lunge'] },
  hinge: { label: 'Hips and hamstrings', w: 3, big: 1, ties: [] },
  push: { label: 'Chest', w: 3, big: 1, ties: ['vpush', 'tri'] },
  hpull: { label: 'Back, rows', w: 2.8, big: 1, ties: ['vpull', 'curl'] },
  vpull: { label: 'Back, pull-ups', w: 2.8, big: 1, ties: ['hpull', 'curl'] },
  vpush: { label: 'Shoulders, press', w: 2.4, big: 1, ties: ['push', 'tri', 'delt'] },
  lunge: { label: 'Legs, lunge', w: 2.1, big: 1, ties: ['squat'] },
  core: { label: 'Core', w: 1.8, ties: [] },
  delt: { label: 'Shoulders, raises', w: 1.5, ties: ['vpush'] },
  curl: { label: 'Biceps', w: 1.4, ties: ['hpull', 'vpull'] },
  tri: { label: 'Triceps', w: 1.4, ties: ['push', 'vpush'] },
  calf: { label: 'Calves', w: 0.9, ties: [] },
  cardio: { label: 'Fat-burn finisher', w: 0, ties: [] },
  warm: { label: 'Warm-up and stretch', w: 0, ties: [] },
};
const ORDER = Object.keys(PATTERNS);

export const owned = (e, profile) => e.eq.every((q) => profile.eq[q]);
export const weightsOwned = (profile) => [...new Set(String(profile.weights || '').split(/[^\d.]+/).map(Number).filter((n) => n > 0 && n < 300))].sort((a, b) => a - b);

// Next dumbbell up or down from w: from the list he owns, or in 5 lb steps.
export function stepWeight(w, dir, profile) {
  const list = weightsOwned(profile);
  if (list.length) { const c = dir > 0 ? list.filter((x) => x > w) : list.filter((x) => x < w); return c.length ? (dir > 0 ? c[0] : c[c.length - 1]) : w; }
  return Math.max(5, dir > 0 ? Math.floor(w / 5) * 5 + 5 : Math.ceil(w / 5) * 5 - 5);
}
function snap(w, profile) {
  const list = weightsOwned(profile);
  if (list.length) return list.filter((x) => x <= w).pop() ?? list[0];
  return Math.max(5, Math.floor(w / 5) * 5);
}

// First guess from body weight and experience. Someone new rounds down; otherwise it is the nearest dumbbell.
export const EXPERIENCE = { new: 1, some: 1.2, years: 1.5 };
function startWeight(e, profile) {
  const k = EXPERIENCE[profile.exp] || 1, w = (e.sf || 0.08) * (+profile.lb || 160) * k, down = snap(w, profile), up = stepWeight(down, 1, profile);
  return k > 1 && up - w < w - down ? up : down;
}

// Every past time this exercise was done, newest first: { when, sets }.
export function past(id, sessions) {
  const out = [];
  for (const s of sessions) for (const it of s.items) if (it.ex === id && it.sets.length) out.push({ when: s.start, sets: it.sets });
  return out.sort((a, b) => b.when - a.when);
}

const bandName = (i, profile) => (profile.bands?.[i] ?? BANDS[i]);
export function loadLabel(e, w) {
  if (e.load === 'db') return `${w} lb each hand`;
  if (e.load === 'db1') return `one ${w} lb dumbbell`;
  if (e.load === 'band') return `${bandName(w, {}) || 'Light'} band`;
  return e.load === 'time' ? '' : 'body weight';
}

// Double progression, set by set: add reps inside the range, then add weight and drop back to the bottom of the range.
// Works from what he really did, also when the coach changed the weight halfway. `each` holds a target per set.
export function suggest(e, sessions, profile, now = Date.now(), n = 3) {
  const hist = past(e.id, sessions), last = hist[0], loaded = e.load === 'db' || e.load === 'db1', band = e.load === 'band', time = e.load === 'time';
  const flat = (o) => ({ ...o, each: Array(n).fill(o.reps) }), dn = (w) => (band ? Math.max(0, w - 1) : stepWeight(w, -1, profile)), nm = (w) => (band ? `the ${BANDS[w].toLowerCase()} band` : `${w} lb`);
  if (!last) {
    const reps = time ? e.lo : loaded ? e.lo + Math.floor((e.hi - e.lo) / 2) : e.lo + Math.round((e.hi - e.lo) / 5);
    if (loaded) return flat({ w: startWeight(e, profile), reps, first: 1, note: 'First time, so this weight is a guess. The first set shows if it should change.' });
    return flat({ w: 0, reps, first: 1, note: 'First time. Stop a couple of reps before you have to.' });
  }
  const W = (h) => { const S = h.sets, end = S[S.length - 1].w || 0, start = S[0].w || 0, at = (w) => S.filter((s) => (s.w || 0) === w); return { start, end, at, avg: (w) => at(w).reduce((a, s) => a + s.r, 0) / Math.max(1, at(w).length), min: (w) => Math.min(...at(w).map((s) => s.r)) }; };
  const L = W(last), B = hist[1] && W(hist[1]), solid = (x, w) => x && x.at(w).length && x.min(w) >= e.lo;
  let w = L.end, basis = L.at(w), said = '', rough = 0;
  if ((loaded || band) && now - last.when > 21 * DAY) { const top = Math.max(...last.sets.map((s) => s.w || 0)), d = dn(top); if (d < top) return flat({ w: d, reps: e.lo, note: `It has been ${Math.round((now - last.when) / DAY)} days, so start a little lighter.` }); }
  // One rough day does not cut the plan: if he was fine at this weight the time before, go back to where he was.
  if ((loaded || band) && L.end < L.start) {
    if (solid(B, L.start)) { w = L.start; basis = B.at(w); rough = 1; said = `Last time was a rough day, so back to ${nm(w)}, where you were.`; } else said = `${cap1(nm(L.start))} was too heavy last time, so start at ${nm(w)}.`;
  } else if ((loaded || band) && L.end > L.start) said = `You moved up to ${nm(w)} last time, so start there.`;
  else if (B && B.end === w && hist[1].sets.length && L.avg(w) < 0.85 * B.avg(w) && (!hist[2] || W(hist[2]).avg(w) <= B.avg(w) * 1.15) && (time || !(loaded || band) || solid(B, w))) { basis = B.at(w); rough = 1; said = 'Last time was a rough day, so this picks up where you were before it.'; }
  const low = Math.min(...basis.map((s) => s.r)), all = (k) => basis.every((s) => s.feel === k), cam = basis.filter((s) => s.cam && s.r > 0 && !time), sloppy = cam.length && cam.reduce((a, s) => a + s.clean, 0) / cam.reduce((a, s) => a + s.r, 0) < 0.6;
  // Each set gets one more than last time, up to the top of the range, and never more than the set before it.
  const more = (top, add = 1) => { const r = basis.map((s) => s.r), out = []; for (let i = 0; i < n; i++) { const b = r[Math.min(i, r.length - 1)], x = b < e.lo && !time ? Math.min(e.lo, b + 2) : Math.min(Math.max(top, b >= top && !loaded && !band ? b + add : 0), b + add); out.push(Math.max(1, i ? Math.min(out[i - 1], x) : x)); } return out; };
  const give = (o, each) => ({ ...o, reps: each[0], each, note: said || o.note });
  // Too many reps with form trouble: earn the next step with cleaner reps first.
  if (sloppy) return give({ w, fix: true, note: 'Same as last time. Clean up the form before adding more.' }, more(e.hi, 0).map((x) => Math.min(e.hi, x)));

  if (loaded || band) {
    const up = band ? Math.min(BANDS.length - 1, w + 1) : stepWeight(w, 1, profile);
    // Small dumbbells jump a lot in percent, so ask for a few more reps first.
    const goal = e.hi + (loaded && up > w && (up - w) / w > 0.3 ? 3 : 0), ready = goal - (all('easy') ? 2 : 0);
    if (low >= ready && basis.length >= 2 && !all('hard') && !rough) {
      if (up > w) return flat({ w: up, reps: e.lo, up: true, note: band ? `Next band up: you got ${low} or more on every set.` : `Up from ${w} lb: you got ${low} or more on every set.` });
      return flat({ w, reps: low + 1, note: 'This is your heaviest, so add a rep and lower it slowly.' });
    }
    // The first guess was far off: work the weight out from what he managed instead of trying it again.
    if (low < e.lo - 1 && !B && w > 0) { const best = Math.max(...basis.map((q) => q.r)), max = w * (1 + best / 30); let d = w; for (let g = 0; g < 15; g++) { const x = dn(d); if (x >= d) break; d = x; if (band || 30 * (max / d - 1) >= e.lo + 2) break; } if (d < w) return flat({ w: d, reps: e.lo + 1, note: `${cap1(nm(w))} was too heavy the first time, so try ${nm(d)}.` }); }
    if (low < e.lo && B && B.at(w).length && B.min(w) < e.lo) { const d = dn(w); if (d < w) return flat({ w: d, reps: e.lo + 2, note: `Down from ${nm(w)}: two sessions in a row fell short of ${e.lo} reps.` }); }
    return give({ w, note: low < e.lo ? 'Same weight. Aim for the bottom of the range on every set.' : all('hard') ? 'Same as last time, since every set was hard.' : 'Same weight, one more rep than last time.' }, more(goal, all('hard') || rough ? 0 : 1));
  }
  if (time) return flat({ w: 0, reps: Math.min(e.hi, low + (all('hard') || rough ? 0 : 5)), note: said || (low >= e.hi ? 'You are at the top of the range. Hold it with better form.' : 'Five seconds longer than last time.') });
  return give({ w: 0, note: low >= e.hi ? 'Past the usual range, so slow each rep down.' : 'One more rep than last time.' }, more(e.hi, all('hard') || rough ? 0 : 1));
}

export const reps2 = (e) => (e.side || e.alt ? 2 : 1); // reps are per side for these
const SETUP = 60, REP = 3.5;
export function itemSeconds(it) {
  const e = BY_ID[it.ex], work = e.load === 'time' ? it.target * reps2(e) : (it.reps ? it.reps.slice(0, it.sets).reduce((a, b) => a + b, 0) / Math.min(it.sets, it.reps.length) : it.target) * REP * reps2(e);
  return SETUP + it.sets * work + (it.sets - 1) * it.rest;
}
export const warmupFor = (p) => (p.legs ? ['Arm_Circles', 'Cat_Stretch', 'Worlds_Greatest_Stretch', 'Bodyweight_Squat'] : ['Arm_Circles', 'Shoulder_Circles', 'Cat_Stretch', 'Childs_Pose']);
export const WARM_SEC = 140;
export const planSeconds = (plan) => (plan.warm ? WARM_SEC : 0) + plan.items.reduce((a, it) => a + itemSeconds(it), 0);


// ---------- what counts as a leg exercise ----------
const LEGS = new Set(['quadriceps', 'hamstrings', 'glutes', 'calves', 'abductors', 'adductors']);
export const isLeg = (e) => ['squat', 'hinge', 'lunge', 'calf'].includes(e.pat) || e.muscles.slice(0, e.prime || 1).some((m) => LEGS.has(m)) || /\bleg|squat|lunge|jump/i.test(e.name);
// The exercises this person should ever see offered.
export const allowed = (e, p) => p.legs || !isLeg(e);

export function candidates(pat, profile) {
  const all = EXERCISES.filter((e) => e.pat === pat && owned(e, profile) && allowed(e, profile) && !(profile.hide || []).includes(e.id));
  return [...all.filter((e) => e.plan), ...all.filter((e) => !e.plan)];
}

export function makeItem(e, sessions, profile, { sets = 3, rest, now } = {}) {
  const s = suggest(e, sessions, profile, now, 5), h = past(e.id, sessions)[0], w0 = h?.sets[0].w; // from: last time's weight, when it changes
  return { ex: e.id, sets, target: s.reps, reps: s.each, base: s.each, w: s.w, w0: s.w, ...(s.first ? { first: 1 } : {}), rest: rest ?? (PATTERNS[e.pat].big ? 75 : e.pat === 'cardio' ? 30 : 60), note: s.note, ...(h && w0 !== s.w && e.load !== 'bw' && e.load !== 'time' ? { from: w0 } : {}), log: [] };
}

// ---------- the 8-week plan ----------
// Muscles, in the order they are shown. top: the ones he asked for. A set counts 1 for the muscle it is for and half for a helper.
export const MUSCLES = {
  side: { name: 'Shoulders', top: 1 }, back: { name: 'Back', top: 1 }, chest: { name: 'Chest', top: 1 }, bi: { name: 'Biceps', top: 1 }, tri: { name: 'Triceps', top: 1 },
  rear: { name: 'Rear shoulders' }, core: { name: 'Core' }, legs: { name: 'Legs' },
};
const HITS = { push: { chest: 1, tri: 0.5 }, vpush: { side: 0.5, tri: 0.5 }, hpull: { back: 1, bi: 0.5, rear: 0.5 }, vpull: { back: 1, bi: 0.5 }, curl: { bi: 1 }, tri: { tri: 1 }, core: { core: 1 }, squat: { legs: 1 }, hinge: { legs: 1 }, lunge: { legs: 1 } };
const HITS_ID = {
  'Close-Grip_Dumbbell_Press': { tri: 1, chest: 0.5 }, 'Push-Ups_-_Close_Triceps_Position': { tri: 1, chest: 0.5 }, Dumbbell_Flyes: { chest: 1 }, 'Cross_Over_-_With_Bands': { chest: 1 },
  Side_Lateral_Raise: { side: 1 }, 'Lateral_Raise_-_With_Bands': { side: 1 }, Standing_Dumbbell_Upright_Row: { side: 1 }, 'Upright_Row_-_With_Bands': { side: 1 },
  Band_Pull_Apart: { rear: 1 }, 'Back_Flyes_-_With_Bands': { rear: 1 }, Reverse_Flyes: { rear: 1 }, 'Scapular_Pull-Up': { back: 0.5 }, 'Straight-Arm_Dumbbell_Pullover': { back: 0.5, chest: 0.5 },
};
export const hits = (id) => HITS_ID[id] || HITS[BY_ID[id]?.pat] || {};

export function setsByMuscle(sessions) {
  const out = {}; for (const s of sessions) for (const it of s.items) { const n = it.sets.filter((q) => q.r > 0).length; for (const [m, f] of Object.entries(hits(it.ex))) out[m] = (out[m] || 0) + n * f; }
  return out;
}

// How much of the planned work an exercise got, 1 being all of it. Null for a first time, since that weight was a guess.
export function gotShare(sets) {
  const S = sets.filter((q) => q.t); return S.length ? S.reduce((a, q) => a + Math.min(1.25, (q.r / q.t) * (q.tw > q.w && q.w ? q.w / q.tw : 1)), 0) / S.length : null;
}
// Muscles that fell well short in the last workout that trained them, and the exercises he missed by stopping early.
export function lastTime(sessions, now = Date.now()) {
  const L = [...sessions].filter((x) => x.start <= now).sort((a, b) => b.start - a.start), seen = {}, tough = {};
  for (const x of L) { if (now - x.start > 10 * DAY) break; const here = {}; for (const it of x.items) { const g = gotShare(it.sets); for (const [m, f] of Object.entries(hits(it.ex))) if (f === 1 && !(m in seen)) (here[m] ||= []).push(g); } for (const [m, a] of Object.entries(here)) { seen[m] = 1; const g = a.filter((v) => v != null); if (g.length && Math.min(...g) < 0.8) tough[m] = x.start; } }
  const P = L.find((x) => !x.own); return { tough, miss: P && now - P.start < 10 * DAY ? P.miss || [] : [] }; // his own workouts in between don't make the plan forget
}

// Two workouts in a row far below what was planned: a pattern, not a bad day.
export function worn(sessions, now = Date.now()) {
  const score = (x) => { const S = x.items.flatMap((i) => i.sets.filter((q) => q.t).map((q) => Math.min(1.25, (q.r / q.t) * (q.tw > q.w && q.w ? q.w / q.tw : 1)))); return S.length >= 4 ? S.reduce((a, b) => a + b, 0) / S.length : 1; };
  const L = [...sessions].sort((a, b) => b.start - a.start).slice(0, 2); return L.length === 2 && now - L[1].start < 12 * DAY && L.every((x) => score(x) < 0.8);
}

// ---------- the program ----------
// Four workouts, always in this order, done on whatever days he can. One round of four is one week of the plan.
// main: the lifts that repeat twice a week, so he sees them go up. more: smaller lifts, most important first. core: last.
// Each line lists the exercise, then what replaces it when he lacks the equipment.
const M = (...ids) => ({ t: 'main', ids }), A = (...ids) => ({ t: 'more', ids }), C = (...ids) => ({ t: 'core', ids }), L = (...ids) => ({ t: 'legs', ids });
const FLOOR = ['Dumbbell_Floor_Press', 'Pushups'], PRESS = ['Standing_Dumbbell_Press', 'Shoulder_Press_-_With_Bands'], ROW = ['Bent_Over_Two-Dumbbell_Row', 'Scapular_Pull-Up', 'Superman'], SIDE = ['Side_Lateral_Raise', 'Lateral_Raise_-_With_Bands'], CURL = ['Dumbbell_Bicep_Curl'], PUSHUP = ['Pushups', 'Push-Up_Wide'];
export const PROGRAM = [
  { name: 'Chest, shoulders and triceps', list: [M(...FLOOR), M(...PRESS), A(...PUSHUP), A(...SIDE), A('Standing_Dumbbell_Triceps_Extension', 'Band_Skull_Crusher', 'Push-Ups_-_Close_Triceps_Position'), C('Plank')] },
  { name: 'Back and biceps', list: [M('Pullups', 'Band_Assisted_Pull-Up'), M(...ROW), L('Stiff-Legged_Dumbbell_Deadlift', 'Butt_Lift_Bridge'), A(...CURL), A('Band_Pull_Apart', 'Reverse_Flyes'), A('Hammer_Curls'), C('Reverse_Crunch')] },
  { name: 'Shoulders and arms', list: [M(...PRESS), L('Dumbbell_Squat', 'Bodyweight_Squat'), A(...SIDE), A(...CURL), A('Lying_Dumbbell_Tricep_Extension', 'Band_Skull_Crusher', 'Push-Ups_-_Close_Triceps_Position'), A('Hammer_Curls'), C('Air_Bike')] },
  { name: 'Chest and back', list: [M(...FLOOR), M('Chin-Up', 'Band_Assisted_Pull-Up'), M(...ROW), A(...PUSHUP), A(...SIDE), C('Spider_Crawl')] },
];
// Sets by week. rir: good reps to leave in the tank.
export const WEEKS = [
  { main: 3, more: 3, core: 2, rir: 3, name: 'Learn', text: 'Find your weights and get every rep clean.' },
  { main: 3, more: 3, core: 2, rir: 3, name: 'Learn', text: 'Same workouts. Add a rep where you can.' },
  { main: 4, more: 3, core: 3, rir: 2, name: 'Build', text: 'The main lifts get a 4th set if you have the time.' },
  { main: 4, more: 3, core: 3, rir: 2, name: 'Build', text: 'Add reps, then weight.' },
  { main: 4, more: 3, core: 3, rir: 2, name: 'Build', text: 'Keep adding reps, then weight.' },
  { main: 4, more: 4, core: 3, rir: 1, name: 'Push', text: 'Work closer to your limit on every set.' },
  { main: 4, more: 4, core: 3, rir: 1, name: 'Push', text: 'Your hardest week.' },
  { main: 2, more: 2, core: 2, rir: 3, name: 'Light', text: 'Only 2 sets at the same weights. Rest up and see how far you came.' },
];
export const COUNT = WEEKS.length * PROGRAM.length;
const REST = { main: 90, legs: 90, more: 60, core: 45 }, SHORT = { main: 60, legs: 60, more: 45, core: 30 };
const fits = (id, p) => { const e = BY_ID[id]; return owned(e, p) && allowed(e, p) && !(p.hide || []).includes(id); };

// Where he is: workout n of the program (0 to 31), from the workouts he saved since it started.
export function planState(sessions, program = {}) {
  const from = program.start ?? Infinity, S = sessions.filter((s) => s.start >= from && Number.isInteger(s.n)).sort((a, b) => a.start - b.start), done = {}; for (const s of S) if (!s.part) done[s.n] = s;
  const n = Object.keys(done).reduce((a, k) => Math.max(a, +k + 1), 0), over = n >= COUNT, k = n % COUNT;
  return { n: k, week: Math.floor(k / 4) + 1, day: k % 4, info: WEEKS[Math.floor(k / 4)], done, over, started: S.length > 0 };
}

// Which exercise fills a line for this person. Under 4 pull-ups in a set, the band helps until they come up.
export function pickFor(line, profile, sessions = [], used = new Set(), mine = {}) {
  const own = mine[line.ids[0]]; if (own && BY_ID[own] && fits(own, profile) && !used.has(own)) return own; // he swapped it, so it stays swapped
  let ids = line.ids; const swap = profile.eq?.bench ? { Dumbbell_Floor_Press: 'Dumbbell_Bench_Press' } : {};
  if (/^(Pullups|Chin-Up)$/.test(ids[0]) && fits('Band_Assisted_Pull-Up', profile)) { const h = [...past('Pullups', sessions), ...past('Chin-Up', sessions)].sort((a, b) => b.when - a.when)[0], b = past('Band_Assisted_Pull-Up', sessions)[0]; if (h && Math.min(...h.sets.map((s) => s.r)) < 4 && !(b && b.when > h.when && Math.min(...b.sets.map((s) => s.r)) >= 10)) ids = ['Band_Assisted_Pull-Up', ...ids]; }
  const ok = (id) => fits(id, profile) && !used.has(id), hit = ids.map((id) => swap[id] || id).find(ok); if (hit) return hit;
  if (line.t === 'legs') return null; const main = BY_ID[ids[0]], best = Object.entries(hits(main.id)).find(([, f]) => f === 1)?.[0];
  return candidates(main.pat, profile).find((e) => ok(e.id) && (!best || hits(e.id)[best]))?.id ?? null;
}

// Days when he plays soccer, as weekday numbers. Returns 'today', 'tomorrow', 'yesterday' or ''.
export function soccerNear(days = [], now = Date.now()) { const d = new Date(now).getDay(); return days.includes(d) ? 'today' : days.includes((d + 1) % 7) ? 'tomorrow' : days.includes((d + 6) % 7) ? 'yesterday' : ''; }

const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`), cap1 = (s) => s[0].toUpperCase() + s.slice(1);
// The next workout of the program, with his weights, fitted to his minutes. Main lifts stay; the end of the list goes first.
export function buildPlan({ minutes, sessions = [], profile, program = {}, now = Date.now() }) {
  const st = planState(sessions, program), W = st.info, P = PROGRAM[st.day], total = Math.max(5, minutes) * 60 + 20, short = minutes < 20, was = lastTime(sessions, now), ease = worn(sessions, now), soccer = soccerNear(program.soccer, now), used = new Set();
  const plan = { minutes, warm: minutes >= 20, n: st.n, week: st.week, day: st.day, name: P.name, rir: W.rir, items: [], cut: [], why: [] }, all = [];
  const line = (id, t, goal, more = {}) => { used.add(id); return { ...makeItem(BY_ID[id], sessions, profile, { now, sets: goal, rest: (short ? SHORT : REST)[t] }), t, ...(t === 'core' ? { fin: 1 } : {}), sets: 0, goal, ...more }; };
  for (const x of P.list) {
    if (x.t === 'legs' && !profile.legs) continue;
    if (x.ids[0] === 'Spider_Crawl' && soccer) { plan.why.push(`Soccer is ${soccer === 'yesterday' ? 'just behind you' : soccer}, so there's no cardio at the end.`); continue; }
    const id = pickFor(x, profile, sessions, used, program.swap); if (id) all.push(line(id, x.t, x.t === 'legs' ? 3 : W[x.t], { slot: x.ids[0] }));
  }
  // Exercises he missed by stopping early come along once, after the main lifts.
  const owed = was.miss.filter((m) => BY_ID[m.ex] && fits(m.ex, profile) && !used.has(m.ex)).slice(0, 2).map((m) => line(m.ex, 'more', Math.min(3, m.sets), { moved: 1, note: 'You missed this last time, so it moved here.' }));
  if (owed.length) { const k = all.findIndex((x) => x.t !== 'main'); all.splice(k < 0 ? all.length : k, 0, ...owed); }
  // What his last workouts change about the written sets. `plan` keeps the written number, so the screen can show both.
  for (const x of all) {
    const weak = Object.entries(hits(x.ex)).find(([m, f]) => f === 1 && was.tough[m]); if (x.goal < 3 || !(weak || (ease && x.t !== 'main'))) continue;
    x.plan = x.goal--; x.note = (x.from != null ? x.note + ' ' : '') + (weak ? `One set less, because your ${MUSCLES[weak[0]].name.toLowerCase()} ${/s$/.test(MUSCLES[weak[0]].name) ? 'were' : 'was'} struggling last time.` : 'One set less, because your last two workouts fell well short.');
  }
  const secs = () => (plan.warm ? WARM_SEC : 0) + all.reduce((a, x) => a + (x.sets ? itemSeconds(x) : 0), 0), up = (x, n) => { const old = x.sets; if (n <= old) return; x.sets = n; if (secs() > total) x.sets = old; }, of = (...t) => all.filter((x) => t.includes(x.t)), main = of('main', 'legs'), more = of('more'), core = of('core');
  for (const x of main) up(x, Math.min(2, x.goal)); for (const x of main) up(x, Math.min(3, x.goal));
  for (const x of more) { up(x, Math.min(3, x.goal)); if (!x.sets) up(x, 2); }
  for (const x of main) up(x, x.goal); for (const x of core) { up(x, x.goal); if (!x.sets) up(x, 2); } for (const x of more) up(x, x.goal);
  if (!all.some((x) => x.sets) && all[0]) all[0].sets = 1;
  // Time to spare: one more set where it counts, never in the light week or when he needs it easier.
  if (all.every((x) => x.sets >= x.goal) && st.week < 8 && !ease) for (const x of [...main, ...more]) if (!x.plan && !x.moved) up(x, Math.min(x.t === 'main' && minutes >= 50 ? 5 : 4, x.goal + 1));
  for (const x of all) if (x.plan && x.plan <= x.sets) delete x.plan;
  plan.items = all.filter((x) => x.sets).map(({ goal, ...x }) => x); plan.cut = all.filter((x) => !x.sets).map((x) => x.ex); plan.brief = total - secs() > 300;
  // Same muscles again within a day: say so once, and leave the choice to him.
  const lately = setsByMuscle(sessions.filter((s) => s.start <= now && now - s.start < 30 * 36e5)), sore = Object.keys(MUSCLES).filter((m) => MUSCLES[m].top && (lately[m] || 0) >= 5 && plan.items.some((x) => hits(x.ex)[m] === 1)).map((m) => MUSCLES[m].name.toLowerCase());
  if (sore.length) plan.why.push(`${cap1(list(sore))} worked hard in the last day. If you're still sore, do this one tomorrow.`);
  if (ease) plan.why.push('Your last two workouts fell well short, so this one is lighter.');
  return plan;
}
export const effort = (rir) => (rir <= 1 ? 'Stop each set when you could do 1 more good rep.' : `Stop each set when you could do ${rir} more good reps.`);

// The whole program on paper: every workout still ahead, with the weights he is on track for. It plays the plan forward with the
// same builder, as if he gets every set and adds about a rep a week. Nothing here is saved.
export function ahead({ first, minutes, sessions = [], profile, program = {}, now = Date.now() }) {
  const st = planState(sessions, program), prog = { ...program, start: program.start ?? now, soccer: [] }, sim = [...sessions], out = {}, seen = {}; if (st.over) return out;
  for (let n = st.n, k = 0; n < COUNT; n++, k++) {
    const d = new Date(now); d.setDate(d.getDate() + Math.floor(k / 4) * 7 + [0, 2, 3, 5][k % 4]); const t = d.getTime(), p = k || !first ? buildPlan({ minutes, sessions: sim, profile, program: prog, now: t }) : first; out[n] = p;
    sim.push({ id: `sim${n}`, start: t, end: t, n, items: p.items.map((it) => { const twice = (seen[it.ex] = (seen[it.ex] || 0) + 1) % 2; return { ex: it.ex, sets: Array.from({ length: it.sets }, (_, i) => { const r = it.reps?.[i] ?? it.reps?.at(-1) ?? it.target; return { w: it.w, r, t: r, ...(twice ? { feel: 'hard' } : {}) }; }) }; }) });
  }
  return out;
}
