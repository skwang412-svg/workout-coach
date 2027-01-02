// Everything is kept in this browser on this phone (localStorage). Nothing is sent anywhere.
const KEY = 'workoutCoach.v1';
export const DEFAULTS = {
  v: 3, view: 'today', minutes: 30, sessions: [], active: null, plan: null, practice: 'Dumbbell_Bicep_Curl', program: { start: null, soccer: [], swap: {} }, own: null, fit: {},
  profile: { ft: '', in: '', lb: '', eq: { dumbbell: true, band: true, bar: true, bench: false }, weights: '5, 10, 15, 20, 25, 30, 35, 40, 45, 50', legs: false, exp: 'some', hide: [], voice: true, sound: true, count: false, listen: false, facing: 'user', ready: 10 },
};
export let saveFailed = false;
export function clean(d) {
  const o = { ...structuredClone(DEFAULTS), ...(d && typeof d === 'object' ? d : {}) };
  o.profile = { ...structuredClone(DEFAULTS.profile), ...(o.profile || {}) }; o.profile.eq = { ...DEFAULTS.profile.eq, ...(o.profile.eq || {}) };
  if (!Array.isArray(o.profile.hide)) o.profile.hide = [];
  o.program = { start: Number.isFinite(d?.program?.start) ? d.program.start : null, soccer: (Array.isArray(d?.program?.soccer) ? d.program.soccer : []).filter((x) => x >= 0 && x <= 6), swap: Object.fromEntries(Object.entries(d?.program?.swap && typeof d.program.swap === 'object' ? d.program.swap : {}).filter(([, v]) => typeof v === 'string')) };
  // First open after the 8-week plan arrived: fill in his dumbbells, drop yesterday's leg picks, keep everything he logged.
  if (d && (d.v || 1) < 2) {
    if (!String(d.profile?.weights || '').trim()) o.profile.weights = DEFAULTS.profile.weights;
    o.plan = null; o.practice = DEFAULTS.practice; o.v = 2;
    if (o.active && !o.active.items?.some((i) => i.log?.length)) o.active = null;
  }
  // The written program replaced the weekly targets: it starts at Workout 1, and everything he logged stays.
  if (d && (d.v || 1) < 3) { o.v = 3; o.plan = null; o.program.start = null; if (o.active && !o.active.items?.some((i) => i.log?.length)) o.active = null; }
  o.sessions = (Array.isArray(o.sessions) ? o.sessions : []).filter((s) => s && Number.isFinite(s.start) && Array.isArray(s.items))
    .map((s) => ({ id: String(s.id ?? s.start), start: +s.start, end: +s.end || +s.start, minutes: +s.minutes || 0, ...(Number.isInteger(s.n) && s.n >= 0 ? { n: s.n, name: String(s.name || '').slice(0, 60) } : {}), ...(s.own ? { own: 1 } : {}), ...(s.part ? { part: 1 } : {}), ...(Array.isArray(s.miss) && s.miss.length ? { miss: s.miss.filter((m) => m && typeof m.ex === 'string').map((m) => ({ ex: m.ex, sets: +m.sets || 2 })) } : {}), items: s.items.filter((i) => i && typeof i.ex === 'string' && Array.isArray(i.sets)).map((i) => ({ ex: i.ex, sets: i.sets.map(cleanSet) })) }));
  // What he taught the coach, per exercise: his full range, and corrections he said are wrong for him.
  o.fit = Object.fromEntries(Object.entries(d?.fit && typeof d.fit === 'object' ? d.fit : {}).map(([k, f]) => [k, { ...(f?.reach >= 0.25 && f.reach < 1 ? { reach: +f.reach } : {}), ...(Array.isArray(f?.off) && f.off.length ? { off: f.off.filter((x) => /^\w+$/.test(x)) } : {}) }]).filter(([, f]) => f.reach || f.off?.length));
  // The workout he is putting together himself.
  o.own = Array.isArray(d?.own?.items) && d.own.items.length ? { warm: !!d.own.warm, items: d.own.items.filter((i) => i && typeof i.ex === 'string') } : null;
  return o;
}
const cleanSet = (s) => ({ w: +s?.w || 0, r: Math.max(0, +s?.r || 0), ...(s?.cam ? { cam: 1, clean: +s.clean || 0, faults: Object.fromEntries(Object.entries(s.faults || {}).filter(([k, v]) => /^\w+$/.test(k) && +v)) } : {}), ...(+s?.travel ? { travel: +s.travel } : {}), ...(+s?.t > 0 ? { t: +s.t } : {}), ...(+s?.aim > 0 ? { aim: +s.aim } : {}), ...(Number.isFinite(s?.tw) ? { tw: +s.tw } : {}), ...(['easy', 'ok', 'hard'].includes(s?.feel) ? { feel: s.feel } : {}), ...(Array.isArray(s?.tempo) ? { tempo: s.tempo.filter((t) => Array.isArray(t) && t.length === 3).map((t) => t.map((v) => +v || 0)) } : {}) });
export function load() { try { return clean(JSON.parse(localStorage.getItem(KEY))); } catch { return clean(null); } }
export function save(db) { try { localStorage.setItem(KEY, JSON.stringify(db)); saveFailed = false; } catch { saveFailed = true; } return !saveFailed; }
