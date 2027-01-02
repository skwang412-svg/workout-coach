// The trainer's judgment during a workout. After every set it decides what the next one should be, and after every
// exercise what the rest of today should be. Pure logic, so tests/adapt.mjs can live through whole workouts.
// The rules follow autoregulated training: APRE sets the next load from the reps just done, and slowing reps mean the limit is near.
import { BY_ID, BANDS, hits, MUSCLES, stepWeight, makeItem, itemSeconds, owned, allowed, past, suggest, gotShare } from './planner.js';

export const aim = (it) => it.reps?.[it.log.length] ?? it.reps?.[it.reps.length - 1] ?? it.target;
const loaded = (e) => e.load === 'db' || e.load === 'db1', isBand = (e) => e.load === 'band', time = (e) => e.load === 'time';
const EASIER = { Pullups: ['Band_Assisted_Pull-Up'], 'Chin-Up': ['Band_Assisted_Pull-Up'], 'Push-Ups_With_Feet_Elevated': ['Pushups'], 'Push-Up_Wide': ['Pushups', 'Dumbbell_Floor_Press'], 'Push-Ups_-_Close_Triceps_Position': ['Pushups', 'Dumbbell_Floor_Press'], Pushups: ['Dumbbell_Floor_Press', 'Cross_Over_-_With_Bands'], 'Sit-Up': ['Crunches'], Reverse_Crunch: ['Crunches'] };
const REST = 30, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const wt = (e, w) => (isBand(e) ? `the ${BANDS[w].toLowerCase()} band` : `${w} lb`);
const down = (e, w, p) => (isBand(e) ? Math.max(0, w - 1) : stepWeight(w, -1, p)), up = (e, w, p) => (isBand(e) ? Math.min(BANDS.length - 1, w + 1) : stepWeight(w, 1, p));
const count = (e, n) => `${n}${time(e) ? ' seconds' : ''}`;

// What a set says about how hard it was.
export function readSet(e, s, rir = 2) {
  const lifts = (s.tempo || []).map((t) => t[0]), n = lifts.length, first = n >= 5 ? [...lifts.slice(0, 3)].sort((a, b) => a - b)[1] : 0, last = n >= 5 ? avg(lifts.slice(-2)) : 0;
  const slowed = n >= 5 && last - first >= 0.4 && last / first >= 1.5;            // about a third of the speed gone
  const other = Object.entries(s.faults || {}).filter(([k]) => k !== 'fast').reduce((a, [, v]) => a + v, 0);
  const sloppy = !!s.cam && !time(e) && s.r >= 4 && s.clean / s.r < 0.6 && other >= s.r * 0.4;
  const left = s.feel === 'easy' ? Math.max(4, rir + 2) : s.feel === 'hard' || s.r < s.aim ? 0 : slowed ? Math.min(1, rir) : rir;
  return { slowed, sloppy, left, can: s.r + left };                               // can: reps he had in him
}

const keep = (a) => JSON.parse(JSON.stringify(a));
// Call right after a set was added to it.log. Changes the sets still to come, and returns what changed and why, or null.
export function afterSet(active, profile, now = Date.now(), sessions = []) {
  const it = active.items[active.cur], e = BY_ID[it.ex], i = it.log.length - 1, s = it.log[i], rir = active.rir ?? 2; it.pause = it.rest;
  if (s.aim == null) s.aim = it.reps?.[i] ?? it.target;
  if (!it.first) { s.t = it.base?.[Math.min(i, it.base.length - 1)] ?? s.aim; if ((loaded(e) || isBand(e)) && it.w0 !== s.w) s.tw = it.w0; }
  const n = it.sets - it.log.length; if (n <= 0 || it.hold) return null;
  const own = active.own, before = keep(active.items), T = s.aim, R = s.r, q = readSet(e, s, rir), lo = own ? Math.min(e.lo, T) : e.lo, // his own workout: his numbers set the floor
    plan = Array.from({ length: n }, (_, k) => it.reps?.[i + 1 + k] ?? it.reps?.[it.reps.length - 1] ?? it.target);
  const set = (list, o = {}) => { it.reps = [...it.log.map((x) => x.aim), ...list]; it.target = it.reps[it.log.length]; if (o.w != null) it.w = o.w; if (o.rest) it.pause = Math.min(150, it.rest + REST); };
  const fall = (top, floor = lo) => plan.map((p, k) => Math.max(Math.min(floor, top), Math.min(p, top - Math.floor(k / 2))));
  const done = (kind, text, say) => ({ kind, text, say: say || text, undo: before, at: it.log.length });
  const short = R < T && s.feel !== 'easy', miss = it.log.slice(-2).filter((x) => x.r < x.aim).length;

  if (time(e)) {
    if (short || s.feel === 'hard') { const x = Math.max(10, Math.floor((short ? R : T - 5) / 5) * 5); set(fall(x, 10), { rest: 1 }); return done('down', `${R} seconds counts. Next hold is ${x}, with 30 seconds more rest.`); }
    if (s.feel === 'easy') { const x = Math.min(e.hi + 30, T + 10); set(plan.map(() => x)); return done('up', `Good. Hold the next one for ${x} seconds.`); }
    return null;
  }

  // Most reps out of shape: make it lighter, whatever the count was.
  if (q.sloppy && s.feel !== 'easy') {
    const bad = R - s.clean, d = loaded(e) || isBand(e) ? down(e, s.w, profile) : s.w;
    if (d < s.w) { const x = clamp(Math.min(plan[0], R), lo, e.hi); set(fall(x), { w: d }); return done('down', `Form slipped on ${bad} of ${R} reps. Use ${wt(e, d)} for ${x} clean ones.`); }
    const x = Math.max(3, Math.round(R * 0.8)); set(fall(x, x)); return done('down', `Form slipped on ${bad} of ${R} reps. Do ${x} next, all of them clean.`);
  }

  if (short) {
    // Two short sets and still far off: stop here, there is nothing more to gain today.
    if (!own && it.dropped && R < lo && n >= 1 && it.log.length >= 3) { it.sets = it.log.length; return done('down', `That's enough of this one. ${R} still counts, and we move on.`); }
    if (loaded(e) || isBand(e)) {
      // With small dumbbells the next one down can be half the weight. If he was close, the same weight for fewer reps trains more.
      const big = loaded(e) && down(e, s.w, profile) < s.w * 0.6 && R >= lo * 0.6;
      if (R < lo && !big) {
        let w = s.w, x = lo; if (isBand(e)) { w = down(e, w, profile); } else { const max = s.w * (1 + Math.max(1, R) / 30); for (let g = 0; g < 12; g++) { const d = down(e, w, profile); if (d >= w) break; w = d; x = Math.floor(30 * (max / w - 1)) - 2; if (x >= lo) break; } x = clamp(x, lo, Math.max(lo, Math.min(e.hi, plan[0]))); }
        if (w < s.w) { it.dropped = 1; set(fall(x), { w }); return done('down', `You got ${R}, so ${wt(e, s.w)} is too heavy today. Take ${wt(e, w)} for ${x}.`); }
      }
      const x = Math.max(1, Math.min(plan[0], R - (q.slowed || s.feel === 'hard' || miss > 1 ? 1 : 0))); set(fall(Math.max(R < lo ? 1 : lo, x), Math.min(lo, x)), { rest: 1 });
      return done('down', `${R} still counts. Same weight, aim for ${it.target}, with 30 seconds more rest.`);
    }
    const swap = (own ? [] : EASIER[e.id] || []).map((id) => BY_ID[id]).find((x) => x && owned(x, profile) && allowed(x, profile) && !(profile.hide || []).includes(x.id) && !active.items.some((y, k) => k !== active.cur && y.ex === x.id));
    if (swap && (R < lo || miss > 1)) {
      const m = makeItem(swap, sessions, profile, { sets: n, rest: it.rest, now }); it.sets = it.log.length; m.note = `Easier than ${e.name.toLowerCase()}, so you can finish your sets.`; active.items.splice(active.cur + 1, 0, m);
      return done('down', `${R} still counts. Finish with ${swap.name.toLowerCase()}${loaded(swap) ? `, ${m.w} lb` : ''}, for ${aim(m)}.`);
    }
    const x = Math.max(1, Math.min(plan[0], R - (miss > 1 ? 1 : 0))); set(fall(x, Math.max(1, x - 1)), { rest: 1 });
    return done('down', `${R} still counts. Aim for ${it.target} next, with 30 seconds more rest.`);
  }

  if (s.feel === 'easy' || (R >= T + 3 && !q.slowed && s.feel !== 'hard')) {
    if (loaded(e)) {
      const max = s.w * (1 + Math.min(30, q.can) / 30); let w = s.w, x = 0;
      for (let g = 0; g < (it.first ? 4 : 1); g++) { const u = up(e, w, profile); if (u <= w || u > s.w * (it.first ? 1.7 : 1.55)) break; const y = Math.floor(30 * (max / u - 1)) - Math.min(rir, 2); if (y < lo - (u - s.w <= 5 ? 1 : 0)) break; w = u; x = Math.max(lo, y); }
      if (w > s.w) { x = Math.min(e.hi, x); it.dropped = 0; set(plan.map(() => x), { w }); return done('up', `That was too light. Go up to ${w} lb for ${x}.`); }
    } else if (isBand(e) && up(e, s.w, profile) > s.w) { const w = up(e, s.w, profile); set(plan.map(() => lo), { w }); return done('up', `That was too light. Take ${wt(e, w)} for ${lo}.`); }
    const x = Math.max(R >= T + 3 ? R : 0, T + 2); set(plan.map(() => x)); return done('up', `You have more in you. Aim for ${x} next.`);
  }

  if (s.feel === 'hard' || q.slowed) {
    const x = Math.max(Math.min(lo, plan[0]), Math.min(plan[0], R - 1)), same = x === plan[0]; set(fall(x), { rest: 1 });
    return done('down', `${s.feel === 'hard' ? 'You got all of them.' : 'Your last reps slowed down a lot.'} ${same ? `Stay at ${x}` : `Aim for ${x}`} next, with 30 seconds more rest.`);
  }
  // In his own workout the sets left always follow what he just did.
  const wasW = it.log[i - 1]?.w ?? it.w0, moved = (loaded(e) || isBand(e)) && s.w !== wasW;
  if (own && (moved || plan.some((x) => x !== R))) { set(plan.map(() => R)); return done('up', `${n === 1 ? 'Last set' : `The other ${n} sets`}: ${R} reps${loaded(e) || isBand(e) ? ` at ${wt(e, s.w)}` : ''}, like this one.`); }
  return null;
}

// He tapped how the last set felt, or fixed the rep count: take back the first decision and decide again.
export function again(active, change, edit, profile, now, sessions) {
  if (change?.undo) { active.items = keep(change.undo); if (change.fresh) delete active.tough; }
  const it = active.items[active.cur], s = it.log[it.log.length - 1]; if (!s) return null; const w = s.w; edit(s); if (s.w !== w) it.w = s.w; it.hold = 0; return judge(active, profile, now, sessions);
}
export const feel = (active, change, how, profile, now, sessions) => again(active, change, (s) => { s.feel = how; }, profile, now, sessions);
// He wants it back the way it was: restore it, and leave this exercise alone from now on.
export function undo(active, change) { active.items = keep(change.undo); active.items[active.cur].hold = 1; if (change.fresh) delete active.tough; }
// Both decisions in one: what the set means, and, when it was the last one, what the exercise means for the rest of today.
export function judge(active, profile, now = Date.now(), sessions = []) {
  const tough = active.tough, a = afterSet(active, profile, now, sessions), it = active.items[active.cur], b = it.log.length >= it.sets ? afterExercise(active, profile, now) : null;
  if (!a && !b) return null; return { kind: (a || b).kind, text: [a?.text, b?.text].filter(Boolean).join(' '), say: [a?.say, b?.say].filter(Boolean).join(' '), undo: (a || b).undo, at: it.log.length, cur: active.cur, ...(active.tough && !tough ? { fresh: 1 } : {}) };
}

const share = (it) => gotShare(it.log || it.sets);

// After an exercise: carry what it showed into the ones still to come, inside the minutes he set.
export function afterExercise(active, profile, now = Date.now()) {
  if (active.own) return null; // he picked these himself, so nothing is cut or moved
  const A = active.items, it = A[active.cur], got = share(it), out = [], before = keep(A), rest = A.slice(active.cur + 1).filter((x) => !x.log.length), nm = (m) => MUSCLES[m].name.toLowerCase();
  const finished = A.slice(0, active.cur + 1).filter((x) => x.log.length).map(share).filter((x) => x != null), bad = finished.filter((x) => x < 0.8).length;
  if (rest.length && !active.tough && bad >= 2 && bad >= finished.length * 0.6) {
    active.tough = 1; let cut = 0; for (const x of rest) if (!x.fin && x.sets > 2) { x.sets--; cut++; } const f = A.findIndex((x) => x.fin && !x.log.length); if (f > active.cur) { A.splice(f, 1); cut++; }
    if (cut) out.push('Today is a tough one, so I made the rest shorter. Your plan for the week stays the same.');
  } else if (rest.length && got != null && got < 0.87) {
    const mine = hits(it.ex), told = [];
    for (const x of rest) {
      if (x.fin) continue; const h = hits(x.ex), e = BY_ID[x.ex], both = Object.keys(h).filter((m) => mine[m]).sort((a, b) => Math.min(h[b], mine[b]) - Math.min(h[a], mine[a]))[0]; if (!both) continue;
      const drop = (1 - got) * Math.min(h[both], mine[both]) * (h[both] === 1 || mine[both] === 1 ? 1 : 0.6); if (drop < 0.07) continue;
      const was = aim(x), list = (x.reps || [x.target]).map((r) => Math.max(Math.min(e.lo, r), Math.min(r - 1, Math.round(r * (1 - drop))))); let how = '';
      if (drop >= 0.22 && x.sets > 2) { x.sets--; how = 'one set less'; const fresh = A.slice(active.cur + 1).find((y) => y !== x && !y.fin && !y.log.length && y.sets < 5 && !Object.keys(hits(y.ex)).some((m) => mine[m])); if (fresh) { fresh.sets++; how += `, and one more of ${BY_ID[fresh.ex].name.toLowerCase()}`; } }
      if (list[0] < was) { x.reps = list; x.target = list[0]; how ||= `${count(e, list[0])} instead of ${was}`; } else if (loaded(e) || isBand(e)) { const d = down(e, x.w, profile); if (d < x.w && drop >= 0.12) { x.w = d; how ||= wt(e, d); } }
      if (how) { x.note = `Easier today, because your ${nm(both)} ${/s$/.test(nm(both)) ? 'are' : 'is'} tired from the ${BY_ID[it.ex].name.toLowerCase()}.`; told.push([e, how, both]); }
    }
    if (told.length) { const [e, how, m] = told[0]; out.push(`Your ${nm(m)} ${/s$/.test(nm(m)) ? 'are' : 'is'} tired, so ${e.name.toLowerCase()} gets ${how}${told.length > 1 ? ', and later ones are easier too' : ''}.`); }
  }
  // Longer rests and slower sets eat his minutes: trim the end, never the start.
  const spent = (now - active.start) / 1000, left = active.minutes * 60 - spent, need = () => A.slice(active.cur + 1).reduce((a, x) => a + itemSeconds(x), 0);
  if (left > 0 && need() > left + 90) {
    let cut = ''; for (let g = 0; g < 40 && need() > left + 90; g++) {
      const L = A.slice(active.cur + 1), f = L.find((x) => x.fin); if (f) { A.splice(A.indexOf(f), 1); cut = 1; continue; }
      const x = [...L].reverse().find((y) => y.sets > 2); if (x) { x.sets--; cut = 1; continue; } if (L.length > 1) { A.pop(); cut = 1; continue; } break;
    }
    if (cut) out.push(`You have about ${Math.max(1, Math.round(left / 60))} minutes left, so I shortened the end to fit.`);
  }
  return out.length ? { kind: 'down', text: out.join(' '), say: out[0], undo: before, later: 1 } : null;
}

// Whole exercises he never got to because he stopped early. They come along to the next workout. One he chose to skip is not owed.
export const missed = (active) => active.items.filter((it) => !it.log.length && !it.fin && !it.skip).slice(0, 3).map((it) => ({ ex: it.ex, sets: it.sets }));

// After a workout: what is different next time, and why. One line for each thing that really changes.
export function nextChanges(session, sessions, profile, now = Date.now()) {
  const out = [], small = [], S = sessions.filter((x) => x.start <= session.start);
  for (const it of session.items) {
    const e = BY_ID[it.ex]; if (!e) continue; const g = gotShare(it.sets), n = suggest(e, S, profile, now), lastW = it.sets[it.sets.length - 1].w || 0, start = it.sets[0].w || 0, what = `${loaded(e) ? `${n.w} lb` : isBand(e) ? `${BANDS[n.w].toLowerCase()} band` : ''}`, reps = [...new Set(n.each.slice(0, 3))].length > 1 ? n.each.slice(0, 3).join(', ') : `${n.reps}`, aimText = `${what ? `${what} for ` : ''}${reps}${time(e) ? ' seconds' : ''}`;
    if (n.fix) out.push({ kind: 'same', name: e.name, text: `Same again, ${aimText}, until the form is clean.` });
    else if (n.up || ((loaded(e) || isBand(e)) && n.w > start)) out.push({ kind: 'up', name: e.name, text: `Up to ${aimText}. ${n.up ? 'You reached the top of the range on every set.' : 'You were ready for more today.'}` });
    else if ((loaded(e) || isBand(e)) && n.w < start) out.push({ kind: 'down', name: e.name, text: `Down to ${aimText}. ${loaded(e) ? `${start} lb` : 'That band'} was too heavy today.` });
    else if (g != null && g < 0.8) out.push({ kind: 'down', name: e.name, text: `${aimText[0].toUpperCase()}${aimText.slice(1)} next time, because today fell short.` });
    else if (n.reps > (it.sets[0].aim ?? it.sets[0].t ?? it.sets[0].r) || n.each.slice(0, it.sets.length).reduce((a, b) => a + b, 0) > it.sets.reduce((a, q) => a + q.r, 0)) small.push(e.name);
  }
  const M = (session.miss || []).filter((m) => BY_ID[m.ex]).map((m) => BY_ID[m.ex].name.toLowerCase()), join = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`), first = (s) => s[0].toUpperCase() + s.slice(1);
  const rank = { down: 0, same: 1, up: 2 }; out.sort((a, b) => rank[a.kind] - rank[b.kind]);
  if (small.length) out.push({ kind: 'up', name: small.length <= 2 ? join(small) : out.length ? `The other ${small.length} exercises` : `All ${small.length} exercises`, text: 'On track, so a rep or a few seconds more than today.' });
  if (M.length) out.unshift({ kind: 'move', name: first(join(M.slice(0, 2))), text: `You didn't get to ${M.length > 1 ? 'these' : 'this'} today, so ${M.length > 1 ? 'they move' : 'it moves'} into your next workout.` });
  return out;
}
