// Screens and the workout flow. Logic lives in planner.js (what to do) and coach.js (counting and cues).
import { EXERCISES } from './exercises.js';
import { BY_ID, BANDS, PATTERNS, WEEKS, PROGRAM, warmupFor, planSeconds, allowed, planState, effort, buildPlan, ahead, makeItem, stepWeight, candidates, past, reps2 } from './planner.js';
import { aim, judge, again, undo, missed, nextChanges } from './adapt.js';
import { Coach, TRACKERS, CUE_TEXT, trackerFor, tipFor, problems } from './coach.js';
import { load, save, clean, saveFailed } from './store.js';
import { unlock, beep, say, hush, heard } from './sound.js';
import { canListen, listen, stopListening } from './listen.js';
import { loadPose } from './pose.js';
import { hasFig, place } from './figure.js';
import { PHASE, drawGraph, tempoBars, avgTempo, trend } from './viz.js';

const $ = (id) => document.getElementById(id), app = $('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
let db = load(), ui = { ex: null, q: '', bq: '', area: '', edit: -1, pat: '', eq: '', trend: '', confirm: '', open: -1, ses: '', week: 0, from: '' };
const P = () => db.profile, hosted = !!document.querySelector('meta[name=version]'); // hosted: the installable copy, outside Claude
const inches = () => (+P().ft || 0) * 12 + (+P().in || 0);
const commit = () => { if (!save(db)) toast('This browser is not saving. Use Chrome, not a private tab.'); };
const talk = (t, o) => { if (P().voice) say(t, o); };
const ding = (k) => { if (P().sound) beep[k](); };

// ---------- words ----------
const loadText = (e, w) => (e.load === 'db' ? `${w} lb in each hand` : e.load === 'db1' ? `one ${w} lb dumbbell` : e.load === 'band' ? `${BANDS[w] || BANDS[0]} band`.toLowerCase() : e.load === 'bw' ? 'body weight' : '');
const targetText = (e, n) => (e.load === 'time' ? `${n} seconds` : `${n} reps`) + (reps2(e) === 2 ? ' each side' : '');
const setText = (e, s) => (e.load === 'time' ? `${s.r}s` : e.load === 'bw' ? `${s.r}` : e.load === 'band' ? `${s.r} (${(BANDS[s.w] || BANDS[0]).toLowerCase()})` : `${s.w} lb × ${s.r}`);
const mmss = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, Math.round(s)) % 60).padStart(2, '0')}`;
const day = (t) => new Date(t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const img = (e) => `style="background-image:url('img/${encodeURIComponent(e.id).replace(/'/g, '%27')}.webp')"`;
const kind = (e) => (hasFig(e.id) ? 'f3' : e.frames === 1 ? 'one' : ''); // f3: start, end and a close-up of the 3D figure
const thumb = (e) => `<div class="thumb ${kind(e)}" ${img(e)} role="img" aria-label="${esc(e.name)}"></div>`;
const demo = (e) => `<div class="demo ${kind(e)}" data-id="${esc(e.id)}" ${img(e)} role="group" aria-label="${esc(e.name)}"></div>`;
const ICON = {
  today: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.2 2"/>', plan: '<path d="M4 20v-5M9.300 20v-8M14.700 20V8.500M20 20V4.500"/>', library: '<path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11"/>', history: '<path d="M4 19V9M10 19V5M16 19v-7M21 19H3"/>', profile: '<circle cx="12" cy="8" r="3.8"/><path d="M4.5 20c1-4 4-5.8 7.500-5.8s6.500 1.800 7.500 5.800"/>',
  cam: '<rect x="3" y="7" width="12.500" height="10" rx="2.500"/><path d="M15.500 11l5-2.800v7.600l-5-2.800"/>', flip: '<path d="M4 12a8 8 0 0 1 13.500-5.700L20 9M20 4v5h-5M20 12a8 8 0 0 1-13.500 5.700L4 15M4 20v-5h5"/>', voice: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/>', mute: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>', swap: '<path d="M4 8h14l-3.500-3.500M20 16H6l3.500 3.500"/>', timer: '<circle cx="12" cy="13" r="7.500"/><path d="M12 9v4l2.500 1.500M9.500 3h5"/>', up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
};
const icon = (k) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
const camTag = (e) => (e.cam ? `<span class="tag cam">${icon('cam')}Camera coach</span>` : e.load === 'time' ? `<span class="tag">${icon('timer')}Timer</span>` : '<span class="tag">Log by hand</span>');
const phaseName = (k, order) => (k === 'hold' && order[0] === 'lower' ? 'Pause' : PHASE[k].name);
const orderOf = (e) => (e.cam && TRACKERS[e.cam].lower === 'out' ? ['lower', 'hold', 'lift'] : ['lift', 'hold', 'lower']);
let toastT; function toast(t) { const el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 3500); }

// ---------- screens ----------
const TABS = [['today', 'Today'], ['plan', 'Plan'], ['library', 'Exercises'], ['history', 'History'], ['profile', 'Profile']];
function render() {
  const v = db.view;
  $('nav').innerHTML = TABS.map(([k, t]) => `<button data-act="go" data-v="${k}" class="${v === k || (k === 'today' && ['workout', 'summary', 'build', 'setup'].includes(v)) ? 'on' : ''}">${icon(k)}${t}</button>`).join('');
  app.innerHTML = (SCREENS[v] || SCREENS.today)(); place(app);
  const lic = $('lic'); if (lic) fetch('fig/LICENSES.txt').then((q) => q.text()).then((t) => { lic.textContent = t; }).catch(() => {});
}
const go = (v) => { db.view = v; ui.confirm = ''; commit(); render(); scrollTo(0, 0); };

// Today's workout rebuilds by itself when the minutes, the equipment or the history change.
const cleanMinutes = () => Math.max(10, Math.min(90, Math.round((+db.minutes || 30) / 5) * 5));
const planKey = () => { const p = P(), g = db.program; return ['v5', cleanMinutes(), db.sessions.length, new Date().toDateString(), JSON.stringify(p.eq), p.weights, p.lb, p.exp, p.legs, p.hide.join(), g.start, g.soccer.join(), JSON.stringify(g.swap)].join('|'); };
function ensurePlan() {
  const key = planKey();
  if (!db.plan || db.plan.key !== key) { db.plan = { ...buildPlan({ minutes: cleanMinutes(), sessions: db.sessions, profile: P(), program: db.program }), key }; ui.open = -1; }
  return db.plan;
}
const ST = () => planState(db.sessions, db.program);
let sheet = null; // every workout still ahead, kept until today's workout changes
function rest32() { const pl = ensurePlan(), k = JSON.stringify([pl.key, pl.items]); if (sheet?.k !== k) sheet = { k, all: ahead({ first: pl, minutes: cleanMinutes(), sessions: db.sessions, profile: P(), program: db.program }) }; return sheet.all; }

const WU = (n) => `Workout ${(n % 4) + 1}`, old = (t) => `<s>${t}</s> `, few = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const repsOf = (it) => Array.from({ length: it.sets }, (_, i) => it.log?.[i]?.aim ?? it.reps?.[i] ?? it.reps?.[it.reps.length - 1] ?? it.target);
const same = (L) => L.every((x) => x === L[0]);
// "3 sets of 10 reps", with the written number crossed out beside it when the coach changed it.
function setsLine(e, it) {
  const L = repsOf(it), time = e.load === 'time', side = reps2(e) === 2 ? ' each side' : '', n = `${it.plan ? old(it.plan) : ''}${few(it.sets, 'set')}`;
  return same(L) ? `${n} of ${L[0]} ${time ? 'seconds' : 'reps'}${side}` : `${n}: ${L.join(', ')} ${time ? 'seconds' : 'reps'}${side}`;
}
const wText = (e, w) => (e.load === 'band' ? `${BANDS[w] || BANDS[0]} band` : e.load === 'bw' ? 'Body weight' : e.load === 'time' ? '' : `${w} lb`);
const weightLine = (e, it) => [e.load === 'time' ? '' : `${it.from != null && it.from !== it.w ? old(wText(e, it.from)) : ''}${wText(e, it.w)}${e.load === 'db' ? ' in each hand' : e.load === 'db1' ? ', one dumbbell' : ''}`, it.sets > 1 ? `rest ${it.rest} sec` : ''].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase());
const reason = (it) => (it.plan || it.from != null || it.moved ? it.note : '');
const planList = (pl) => `<ol class="plan">${pl.items.map((it, i) => { const e = BY_ID[it.ex], open = ui.open === i, r = reason(it); return `<li class="${open ? 'open' : ''}"><button class="face" data-act="open" data-i="${i}" aria-expanded="${open}"><i class="no">${i + 1}</i><span class="grow"><h3>${esc(e.name)}</h3><b class="dose">${setsLine(e, it)}</b><span class="muted">${weightLine(e, it)}</span></span>${thumb(e)}</button>${r ? `<p class="chg ${it.plan || it.from > it.w ? 'down' : 'up'}">${esc(r)}</p>` : ''}
    ${open ? `<div class="more">${weightStep(e, it.w, 'pw', `data-i="${i}"`)}<div class="step"><button data-act="sets" data-i="${i}" data-d="-1" aria-label="One set fewer">−</button><b>${it.sets}</b><button data-act="sets" data-i="${i}" data-d="1" aria-label="One set more">+</button><span class="muted">sets</span></div><div class="row"><button data-act="peek" data-id="${esc(e.id)}">How to do it</button><button data-act="swap" data-i="${i}">${icon('swap')}Swap</button><button data-act="drop" data-i="${i}">Remove</button></div></div>` : ''}</li>`; }).join('')}</ol>
  ${pl.items.length ? '' : '<p>Nothing left in this workout. Change the minutes to build it again.</p>'}
  ${pl.cut?.length ? `<p class="muted">Left out to fit ${cleanMinutes()} minutes: ${pl.cut.map((id) => esc(BY_ID[id].name.toLowerCase())).join(', ')}.</p>` : ''}`;
const minutesOf = (pl) => Math.max(1, Math.round(planSeconds(pl) / 60));
const factsLine = (pl) => `${few(pl.items.length, 'exercise')}, about ${minutesOf(pl)} minutes${pl.warm ? ' with warm-up' : ''}`;
function drawToday() { const pl = ensurePlan(); $('minutes').textContent = `${cleanMinutes()} min`; $('facts').textContent = factsLine(pl); $('planList').innerHTML = planList(pl); $('startb').disabled = !pl.items.length; commit(); }

// Only in the installable copy: put it on the home screen, and bring over what the earlier version saved.
function hostCards(need) {
  const w = window.pwa || {}, inst = w.installed ? '' : `<div class="card slim"><div class="grow"><h3>Put it on your home screen</h3><p class="muted">${w.ask ? 'Then it opens like any app, always on the newest version.' : "In Chrome, tap the three dots, then Add to Home screen."}</p></div>${w.ask ? '<button data-act="install">Install</button>' : ''}</div>`;
  return inst + (need && !db.sessions.length ? '<div class="card slim"><div class="grow"><h3>Used the first version?</h3><p class="muted">In it, open History, then Backup, and tap Copy my data. Then come back and tap Paste.</p></div><button data-act="paste">Paste</button></div>' : '');
}
// The best set of an exercise early in the plan and lately, for "Then and now".
function thenNow(st) {
  if (st.n < 8) return []; const t0 = db.program.start, first = (h) => db.sessions.find((x) => x.start === h.when)?.n < 8, late = (h) => db.sessions.find((x) => x.start === h.when)?.n >= st.n - 5, best = (h) => h.sets.reduce((a, q) => (q.w > a.w || (q.w === a.w && q.r > a.r) ? q : a));
  return [...new Set(db.sessions.flatMap((x) => x.items.map((i) => i.ex)))].filter((id) => BY_ID[id] && BY_ID[id].pat !== 'cardio').map((id) => { const H = past(id, db.sessions).filter((h) => h.when >= t0), a = H.filter(first).pop(), b = H.find(late); return a && b && a !== b ? { e: BY_ID[id], a: best(a), b: best(b) } : null; }).filter(Boolean).slice(0, 8);
}
// One workout as a table: every exercise with sets, reps, weight and rest. items: planned ones, or what he did.
function sheetTable(items, did) {
  const unit = (e, v) => `${v}${e.load === 'time' ? ' sec' : ''}${reps2(e) === 2 ? ' a side' : ''}`;
  return `<table class="sheet"><thead><tr><th>Exercise</th><th>Sets</th><th>Reps</th><th>Weight</th>${did ? '' : '<th>Rest</th>'}</tr></thead><tbody>${items.map((it) => { const e = BY_ID[it.ex]; if (!e) return '';
    const L = did ? it.sets.map((s) => s.r) : repsOf(it), W = did ? [...new Set(it.sets.map((s) => s.w))] : [it.w], w = e.load === 'bw' || e.load === 'time' ? 'Body' : e.load === 'band' ? W.map((x) => BANDS[x] || BANDS[0]).join(', ') + ' band' : `${W.join(', ')} lb${e.load === 'db' ? ' each' : ''}`;
    return `<tr data-act="peek" data-id="${esc(e.id)}"><td><button class="lk">${esc(e.name)}</button></td><td>${!did && it.plan ? old(it.plan) : ''}${did ? L.length : it.sets}</td><td>${unit(e, same(L) ? L[0] : L.join(', '))}</td><td>${!did && it.from != null && it.from !== it.w && e.load !== 'band' ? old(it.from) : ''}${w}</td>${did ? '' : `<td>${it.sets > 1 ? it.rest + 's' : ''}</td>`}</tr>`; }).join('')}</tbody></table>`;
}

const SCREENS = {
  today() {
    db.minutes = cleanMinutes(); const p = P(), need = !+p.lb || !inches(), a = db.active;
    if (a) return `<p class="eyebrow">In progress</p><h1>${esc(a.name || 'Your workout')}</h1><ol class="plan">${a.items.map((it, i) => { const e = BY_ID[it.ex], n = it.log.length; return `<li><button class="face" data-act="jump" data-i="${i}"><i class="no ${n >= it.sets ? 'ok' : ''}">${n >= it.sets ? '✓' : i + 1}</i><span class="grow"><h3>${esc(e.name)}</h3><b class="dose">${setsLine(e, it)}</b><span class="muted">${n ? `${n} of ${few(it.sets, 'set')} done` : weightLine(e, it)}</span></span>${thumb(e)}</button></li>`; }).join('')}</ol><div class="dock"><button class="main" data-act="resume">Continue workout</button></div>`;
    const pl = ensurePlan(), st = ST(), again = db.sessions.some((s) => new Date(s.start).toDateString() === new Date().toDateString() && Number.isInteger(s.n) && !s.part), first = !db.sessions.length;
    return `${again ? '<p class="doneday">✓ You\'re done for today. This one is next.</p>' : ''}<p class="eyebrow">Week ${st.week} of 8, workout ${st.day + 1} of 4</p><h1>${esc(pl.name)}</h1><p class="muted" id="facts">${factsLine(pl)}</p>
    <button class="wide ownb" data-act="own">${db.own?.items.length ? `Back to your own workout (${few(db.own.items.length, 'exercise')})` : 'Make my own workout instead'}</button>
    <div class="time"><span>Time you have</span><button data-act="min" data-d="-5" aria-label="5 minutes less">−</button><b id="minutes" aria-live="polite">${db.minutes} min</b><button data-act="min" data-d="5" aria-label="5 minutes more">+</button></div>
    ${need ? `<div class="card slim"><div class="grow"><h3>Add your height and weight first</h3><p class="muted">Your starting weights come from them.</p></div><button data-act="go" data-v="profile">Add</button></div>` : first ? '<p class="tip">First workout: these weights are my starting guess for your size. After your first set I correct them.</p>' : ''}
    ${hosted ? hostCards(need) : ''}${pl.why.map((t) => `<p class="tip">${esc(t)}</p>`).join('')}<div id="planList">${planList(pl)}</div>
    <p class="muted">${effort(pl.rir)} Tap an exercise to see it, change it or swap it.</p>
    <div class="dock"><button class="main" id="startb" data-act="start" ${pl.items.length ? '' : 'disabled'}>Start workout</button></div>`;
  },

  plan() {
    const st = ST(), sel = ui.week || st.week, W = WEEKS[sel - 1], all = rest32(), tn = thenNow(st), a = db.active, cards = [0, 1, 2, 3].map((d) => {
      const n = (sel - 1) * 4 + d, s = st.done[n], next = n === st.n, x = next && a?.n === n ? a : all[n];
      const tag = s ? `<span class="tag up">✓ Done ${day(s.start)}</span>` : next ? `<span class="tag now">${a?.n === n ? 'In progress' : 'Next'}</span>` : n < st.n ? '<span class="tag">Skipped</span>' : '';
      return `<section class="card wk ${next ? 'nextup' : ''}"><div class="wkh"><span class="eyebrow">Workout ${d + 1}</span>${tag}</div><h2>${esc(PROGRAM[d].name)}</h2>${s ? sheetTable(s.items, true) : x ? sheetTable(x.items) : ''}${s || !x?.cut?.length ? '' : `<p class="muted">Not in ${cleanMinutes()} minutes: ${x.cut.map((id) => esc(BY_ID[id].name.toLowerCase())).join(', ')}.</p>`}${next ? `<button class="main" data-act="${a ? 'resume' : 'go'}" data-v="today">${a ? 'Continue workout' : 'Go to this workout'}</button>` : ''}</section>`; }).join('');
    const later = sel > st.week || (sel === st.week && st.day < 3);
    return `<h1>Your 8-week plan</h1><p>4 workouts, always in the same order. Do the next one on any day you have time.</p>
    <div class="wkpick" role="group" aria-label="Week">${WEEKS.map((w, i) => `<button data-act="week" data-n="${i + 1}" class="${i + 1 === sel ? 'on' : ''} ${i + 1 < st.week ? 'past' : ''}" aria-pressed="${i + 1 === sel}" aria-label="Week ${i + 1}">${i + 1}</button>`).join('')}</div>
    <h2 class="wkt">Week ${sel}${sel === st.week ? ', where you are now' : ''}</h2><p class="muted">${W.text} ${effort(W.rir)}</p>${cards}
    ${later ? '<p class="muted">Workouts you haven\'t reached yet show goals. They go up or down with how you really do.</p>' : ''}<p class="muted">"Each" means in each hand. Built for ${cleanMinutes()} minutes. Change the time on Today and this changes too.</p>
    ${tn.length ? `<div class="card pad"><h3>Then and now</h3><table class="tn"><tr><th></th><th>First</th><th>Latest</th></tr>${tn.map((x) => `<tr><td>${esc(x.e.name)}</td><td>${esc(setText(x.e, x.a))}</td><td class="${x.b.w > x.a.w || (x.b.w === x.a.w && x.b.r > x.a.r) ? 'good' : ''}">${esc(setText(x.e, x.b))}</td></tr>`).join('')}</table></div>` : ''}
    <details class="card pad"><summary>How the plan adjusts to you</summary><ul><li>When you get every rep, you do one more next time. At the top of the range, the weight goes up and the reps start low again.</li><li>If you fall short in a set, the next set changes right away.</li><li>If a muscle struggles, it gets one set less in the next workout.</li><li>If you stop early, the exercises you missed move into the next workout.</li><li>With less time, the main lifts stay and the smaller ones drop off the end.</li></ul></details>
    <details class="card pad"><summary>Why it's built this way</summary><ul><li><b>Each muscle about twice a week:</b> with 4 workouts a week of 30 to 45 minutes, your shoulders, back, chest and arms get about 12 sets a week or more. The American College of Sports Medicine's 2026 guidelines suggest about 10 for growth.</li><li><b>Reps first, then weight:</b> in an 8-week trial, adding reps built about as much muscle as adding weight (Plotkin and others, 2022). That suits dumbbells that go up 5 lb at a time.</li><li><b>Not to failure:</b> a 2022 review found no clear extra growth from going until you can't lift.</li><li><b>The light week:</b> a breather and a check of how far you came.</li><li><b>Losing fat:</b> food does most of it, and lifting keeps the muscle while you lose.</li></ul></details>
    ${st.started ? (ui.confirm === 'restart' ? '<div class="card pad"><p>Start again from week 1? Your workouts and weights are kept.</p><div class="row"><button data-act="restart">Start again</button><button data-act="unconfirm">Keep going</button></div></div>' : '<p><button class="quiet" data-act="askrestart">Start the plan again</button></p>') : ''}`;
  },

  // His own workout, step 1: pick the exercises. Also used to add one to a workout under way.
  build() {
    const a = db.active, n = a ? 0 : db.own?.items.length || 0, last = !a && !n && !ui.bq && lastOwn();
    return `${a ? '<button class="quiet back" data-act="resume">Back to your workout</button>' : ''}<h1>${a ? 'Add an exercise' : 'Your own workout'}</h1><p>${a ? 'Tap one to put it at the end of this workout.' : 'Tap the exercises you want today. Your plan waits where it is.'}</p>
    ${last ? `<div class="card slim"><div class="grow"><h3>Same as last time?</h3><p class="muted">${esc(last.items.map((i) => BY_ID[i.ex].name).join(', '))}</p></div><button data-act="ownlast">Use it</button></div>` : ''}
    <input id="bq" type="search" aria-label="Search exercises" value="${esc(ui.bq)}" placeholder="Search: row, curl, chest">
    <div class="chips" role="group" aria-label="Body area">${[['', 'All'], ...AREAS.filter((x) => pickable().some((e) => x[2].includes(e.pat)))].map(([k, t]) => `<button data-act="area" data-k="${k}" class="${ui.area === k ? 'on' : ''}" aria-pressed="${ui.area === k}">${t}</button>`).join('')}</div>
    <div id="picks">${pickList()}</div>
    <div class="dock">${a ? '<button class="main" data-act="resume">Back to your workout</button>' : `<button class="main" id="nextb" data-act="ownset" ${n ? '' : 'disabled'}>${n ? `Next: ${few(n, 'exercise')}` : 'Pick at least one'}</button>`}</div>`;
  },
  // Step 2: sets, reps and weight for each, then start.
  setup() {
    const o = db.own; if (!o?.items.length || db.active) return SCREENS.today();
    return `<button class="quiet back" data-act="own">Add or remove exercises</button><h1>Your own workout</h1><p class="muted">${few(o.items.length, 'exercise')}, about ${minutesOf({ warm: o.warm, items: o.items })} minutes. Tap a number to type it.</p>
    ${o.items.map((it, i) => { const e = BY_ID[it.ex], h = past(e.id, db.sessions)[0]; return `<section class="card pad own1"><div class="ownh"><i class="no">${i + 1}</i><h3 class="grow">${esc(e.name)}</h3>${i ? `<button class="sq quiet" data-act="ownup" data-i="${i}" aria-label="Move ${esc(e.name)} up">${icon('up')}</button>` : ''}<button class="sq quiet" data-act="owndrop" data-i="${i}" aria-label="Remove ${esc(e.name)}">${icon('close')}</button></div>
      <p class="muted">${h ? `Last time: ${h.sets.map((q) => esc(setText(e, q))).join(', ')}` : 'First time, so the weight is my guess.'}</p><div class="duo">${num('os', it.sets, 'Sets', 'sets', `data-i="${i}"`)}${num('or', it.reps[0], unitOf(e).replace(/^./, (c) => c.toUpperCase()), e.load === 'time' ? 'seconds' : 'reps', `data-i="${i}"`)}</div>${weightNum(e, it.w, 'ow', `data-i="${i}"`)}</section>`; }).join('')}
    <label class="check"><input type="checkbox" id="ownwarm" ${o.warm ? 'checked' : ''}>Start with the 2-minute warm-up</label>
    <div class="dock"><button class="main" data-act="ownstart">Start workout</button></div>`;
  },

  workout() {
    const a = db.active; if (!a) return SCREENS.today(); if (ui.ex) return detail(BY_ID[ui.ex]);
    if (a.warm) return `<p class="eyebrow">First, 2 minutes</p><h1>Warm-up</h1><p class="muted">Four easy moves, 30 seconds each. I'll call them out.</p>${warmupFor(P()).map((i) => `<div class="card"><div class="face">${thumb(BY_ID[i])}<span class="grow"><h3>${esc(BY_ID[i].name)}</h3></span></div></div>`).join('')}
      <p><button class="quiet" data-act="skipwarm">Skip the warm-up</button></p><div class="dock"><button class="main" data-act="warm">Start warm-up</button></div>`;
    const it = a.items[a.cur], e = BY_ID[it.ex], k = it.log.length, done = k >= it.sets, nx = a.items[a.cur + 1], time = e.load === 'time', unit = time ? 'seconds' : 'reps';
    const main = done ? (nx ? `<button class="main" data-act="next">Next: ${esc(BY_ID[nx.ex].name)}</button>` : '<button class="main" data-act="finish">Finish workout</button>') : e.cam ? `<button class="main" data-act="cam">${icon('cam')}Start set ${k + 1}</button>` : time ? `<button class="main" data-act="timer">${icon('timer')}Start ${aim(it)}-second timer</button>` : `<button class="main" data-act="logset">Set ${k + 1} done</button>`;
    return `<div class="track" role="img" aria-label="Exercise ${a.cur + 1} of ${a.items.length}">${a.items.map((x, i) => `<i style="--f:${Math.min(1, x.log.length / x.sets)}" class="${i === a.cur ? 'on' : ''}"></i>`).join('')}</div><p class="eyebrow ex">Exercise ${a.cur + 1} of ${a.items.length}</p>
    <div class="exh"><div class="grow"><h1>${esc(e.name)}</h1><p class="lead">${setsLine(e, { ...it, plan: 0 })}${e.load === 'time' ? '' : `, ${esc(loadText(e, it.w))}`}</p></div><button class="watch" data-act="watch">${thumb(e)}Watch it</button></div>
    ${setTable(e, it)}${a.change?.cur === a.cur && k ? coachBox(a.change, it, false) : ''}${!k && reason(it) ? `<p class="chg up">${esc(reason(it))}</p>` : ''}
    ${ui.edit >= 0 && it.log[ui.edit] ? didBox(e, it, ui.edit) : ''}${done ? '' : `<div class="card pad"><h3>Set ${k + 1}</h3>${weightNum(e, it.w, 'w')}${num('hand', it.hand ?? aim(it), unitOf(e), unit)}${e.cam || time ? `<button class="wide" data-act="logset">${e.cam ? `Log set ${k + 1} without the camera` : `Log set ${k + 1} without the timer`}</button>` : '<p class="muted">Put in what you did, then tap the button below.</p>'}</div>`}
    <div id="show">${demo(e)}</div><details class="card pad"><summary>How to do it</summary><ol>${e.how.map((h) => `<li>${esc(h)}</li>`).join('')}</ol>${a.rir != null && !time ? `<p class="muted">${effort(a.rir)}</p>` : ''}</details>
    ${nx && !done ? `<p class="muted">Next: ${esc(BY_ID[nx.ex].name)}, ${setsLine(BY_ID[nx.ex], { ...nx, plan: 0 })}</p>` : ''}
    <p class="row">${a.cur ? '<button class="quiet" data-act="prev">Back</button>' : ''}${!done && nx ? '<button class="quiet" data-act="next">Skip exercise</button>' : ''}${a.own ? '<button class="quiet" data-act="own">Add exercise</button>' : ''}<button class="quiet" data-act="finish">End workout</button></p>
    ${ui.confirm === 'finish' ? '<div class="card pad" id="ask"><p>No sets are logged yet. End without saving?</p><div class="row"><button data-act="discard">End it</button><button data-act="unconfirm">Keep going</button></div></div>' : ui.confirm === 'early' ? `<div class="card pad" id="ask"><p>End here? ${esc(leftText(a))}</p><div class="row"><button data-act="finish" data-sure="1">End and save</button><button data-act="unconfirm">Keep going</button></div></div>` : ''}
    <div class="dock">${main}</div>`;
  },

  summary() {
    const s = db.sessions.find((x) => x.id === db.lastDone); if (!s) return SCREENS.today();
    const st = ST(), all = rest32(), pl = all[st.n], sets = s.items.reduce((a, i) => a + i.sets.length, 0), vol = s.items.reduce((a, i) => a + i.sets.reduce((b, q) => { const l = BY_ID[i.ex]?.load; return b + (l === 'db' ? 2 : l === 'db1' ? 1 : 0) * q.w * q.r; }, 0), 0);
    return `<p class="eyebrow">${s.own ? 'Your own workout' : s.n != null ? `Week ${Math.floor(s.n / 4) + 1}, ${WU(s.n).toLowerCase()}` : 'Saved'}</p><h1>${s.part ? 'Saved what you did' : 'Workout done'}</h1><div class="stats"><div><b>${Math.max(1, Math.round((s.end - s.start) / 60000))}</b><span>minute${s.end - s.start < 90000 ? '' : 's'}</span></div><div><b>${sets}</b><span>set${sets === 1 ? '' : 's'}</span></div><div><b>${vol.toLocaleString()}</b><span>lb lifted</span></div></div>
    ${pl ? `<div class="card pad nextup"><span class="eyebrow">${db.wrap ? 'All 8 weeks done. Week 1 again, with your new weights' : s.part ? 'You stopped early, so this one stays next' : s.own ? 'Your plan, right where it was' : 'Next time'}</span><h2>${WU(st.n)}: ${esc(pl.name)}</h2><p class="muted">Any day you like. ${few(pl.items.length, 'exercise')}, about ${minutesOf(pl)} minutes.</p></div>` : ''}
    ${changesCard(s)}<h2>What you did</h2>
    ${s.items.map((i) => { const e = BY_ID[i.ex]; if (!e) return ''; const at = Object.keys(all).map(Number).sort((a, b) => a - b).find((n) => all[n].items.some((x) => x.ex === i.ex)), nx = at != null && all[at].items.find((x) => x.ex === i.ex), f = {}; let reps = 0; i.sets.forEach((q) => { if (q.cam) { reps += q.r; for (const [k, v] of Object.entries(q.faults || {})) f[k] = (f[k] || 0) + v; } }); const tip = e.cam && reps ? tipFor(e.cam, f, reps) : '', t = i.sets.flatMap((q) => q.tempo || []);
      return `<div class="card pad"><div class="face">${thumb(e)}<span class="grow"><h3>${esc(e.name)}</h3><span class="dose">${i.sets.map((q) => esc(setText(e, q))).join(', ')}</span></span></div>${t.length ? tempoLine(t, orderOf(e)) : ''}${tip ? `<p><span class="fixmark">Work on</span> ${esc(tip)}</p>` : ''}${nx ? `<p class="muted">Again in ${WU(at)}: ${setsLine(e, { ...nx, plan: 0 })}${loadText(e, nx.w) && e.load !== 'bw' ? ', ' + esc(loadText(e, nx.w)) : ''}.</p>` : ''}</div>`; }).join('')}
    <div class="dock"><button class="main" data-act="go" data-v="today">Done</button></div>`;
  },

  library() {
    if (ui.ex) return detail(BY_ID[ui.ex]);
    const q = ui.q.toLowerCase(), list = EXERCISES.filter((e) => allowed(e, P()) && (!q || (e.name + ' ' + e.muscles.join(' ')).toLowerCase().includes(q)) && (!ui.pat || e.pat === ui.pat) && (!ui.eq || (ui.eq === 'cam' ? e.cam : ui.eq === 'none' ? !e.eq.length : e.eq.includes(ui.eq))));
    return `<h1>Exercises</h1><input id="q" type="search" aria-label="Search exercises" value="${esc(ui.q)}" placeholder="Search: curl, chest, back">
    <div class="row" style="margin-top:8px"><select id="pat" class="grow" aria-label="Body area"><option value="">All areas</option>${Object.entries(PATTERNS).filter(([k]) => EXERCISES.some((e) => e.pat === k && allowed(e, P()))).map(([k, v]) => `<option value="${k}" ${ui.pat === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select>
    <select id="eq" class="grow" aria-label="Equipment"><option value="">Any equipment</option>${[['cam', 'Camera coach'], ['dumbbell', 'Dumbbells'], ['band', 'Bands'], ['bar', 'Pull-up bar'], ['none', 'Body weight'], ['bench', 'Bench']].map(([k, t]) => `<option value="${k}" ${ui.eq === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    <p class="muted">${list.length} exercises</p>
    <div class="grid">${list.map((e) => `<button class="tile" data-act="ex" data-id="${esc(e.id)}">${thumb(e)}<h3>${esc(e.name)}</h3><span class="muted">${esc(e.muscles.slice(0, e.prime).join(', '))}</span>${e.cam ? camTag(e) : ''}</button>`).join('')}</div>`;
  },

  history() {
    const S = [...db.sessions].sort((a, b) => b.start - a.start), used = [...new Set(S.flatMap((s) => s.items.map((i) => i.ex)))].filter((i) => BY_ID[i]);
    const id = used.includes(ui.trend) ? ui.trend : used[0], e = BY_ID[id], t0 = new Date(); t0.setHours(0, 0, 0, 0);
    const days = [6, 5, 4, 3, 2, 1, 0].map((n) => { const d = new Date(t0); d.setDate(d.getDate() - n); const k = d.toDateString(); return { d, n: S.filter((s) => new Date(s.start).toDateString() === k).reduce((a, s) => a + s.items.reduce((b, i) => b + i.sets.length, 0), 0) }; }), most = Math.max(1, ...days.map((x) => x.n));
    const loaded = e && (e.load === 'db' || e.load === 'db1'), H = e ? past(id, S).slice(0, 12).reverse() : [], best = (h) => (loaded ? Math.max(...h.sets.map((s) => s.w)) : Math.max(...h.sets.map((s) => s.r)));
    return `<h1>History</h1>
    <div class="card pad"><h3>${days.reduce((a, x) => a + x.n, 0)} sets in the last 7 days</h3><div class="week">${days.map((x) => `<div><em>${x.n || ''}</em><i style="height:${Math.round(x.n / most * 72) + 3}px" class="${x.n ? 'on' : ''}"></i><span>${x.d.toLocaleDateString(undefined, { weekday: 'narrow' })}</span></div>`).join('')}</div></div>
    ${S.length ? '' : '<p class="muted">Finish a workout and it shows up here, with every set, weight and rep time.</p>'}
    ${e ? `<div class="card pad"><select id="trend" aria-label="Exercise">${used.map((i) => `<option value="${esc(i)}" ${i === id ? 'selected' : ''}>${esc(BY_ID[i].name)}</option>`).join('')}</select>${trend(H.map((h) => ({ x: new Date(h.when).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), y: best(h), text: esc(h.sets.map((s) => setText(e, s)).join(', ')) })), loaded ? 'lb' : e.load === 'time' ? 'seconds' : 'reps')}<ul class="plain">${[...H].reverse().map((h) => `<li><span>${day(h.when)}</span> ${h.sets.map((s) => esc(setText(e, s))).join(', ')}</li>`).join('')}</ul></div>` : ''}
    ${S.length ? '<h2>Workouts</h2>' : ''}${S.map((s) => { const open = ui.ses === s.id; return `<div class="card"><button class="face pad" data-act="ses" data-id="${esc(s.id)}" aria-expanded="${open}"><span class="grow"><h3>${s.own ? 'Your own workout' : s.name ? `${WU(s.n)}: ${esc(s.name)}` : day(s.start)}</h3><span class="dose">${s.name || s.own ? `${day(s.start)}, ` : ''}${Math.max(1, Math.round((s.end - s.start) / 60000))} minutes, ${s.items.reduce((a, i) => a + i.sets.length, 0)} sets</span></span></button>
      ${open ? `<div class="more">${s.items.map((i) => { const x = BY_ID[i.ex] || { name: i.ex, load: 'db' }; return `<h3>${esc(x.name)}</h3><div class="sets">${i.sets.map((q) => `<div class="set"><b>${esc(setText(x, q))}</b>${q.tempo?.length ? tempoBars(q.tempo, orderOf(x)) : ''}</div>`).join('')}</div>${i.sets.some((q) => q.tempo?.length) ? tempoLine(i.sets.flatMap((q) => q.tempo || []), orderOf(x)) : ''}`; }).join('')}
      ${ui.confirm === s.id ? `<div class="row"><button data-act="delses" data-id="${esc(s.id)}">Yes, delete it</button><button data-act="unconfirm">Keep it</button></div>` : `<button class="quiet" data-act="askdel" data-id="${esc(s.id)}">Delete workout</button>`}</div>` : ''}</div>`; }).join('')}
    <details class="card pad"><summary>Backup</summary><p class="muted">Your history is only on this phone. Clearing Chrome's data erases it, so keep a copy now and then.</p>
    <div class="row"><button data-act="copy">Copy my data</button><button data-act="download" id="dl" ${downloads || !window.claude ? '' : 'hidden'}>Download a file</button></div>
    <label for="restore">Restore from a copy</label><textarea id="restore" rows="3" placeholder="Paste your copied data here"></textarea><p><button data-act="restore">Restore</button></p></details>`;
  },

  profile() {
    const p = P();
    return `<h1>Profile</h1>
    <label for="ft">Height</label><div class="row"><input id="ft" class="grow" type="number" inputmode="numeric" min="3" max="8" value="${esc(p.ft)}" placeholder="feet" aria-label="Feet"><input id="in" class="grow" type="number" inputmode="numeric" min="0" max="11" value="${esc(p.in)}" placeholder="inches" aria-label="Inches"></div>
    <label for="lb">Weight in pounds</label><input id="lb" type="number" inputmode="decimal" min="60" max="600" value="${esc(p.lb)}">
    <label for="exp">Lifting experience</label><select id="exp">${[['new', 'New to it'], ['some', 'Some'], ['years', 'Years of it']].map(([k, t]) => `<option value="${k}" ${p.exp === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
    <label class="check"><input type="checkbox" id="legs" ${p.legs ? 'checked' : ''}>Leg exercises</label>
    <h2>Soccer days</h2><p class="muted">I leave out the cardio finisher around them.</p><div class="days">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button data-act="soccer" data-d="${d}" class="${db.program.soccer.includes(d) ? 'on' : ''}" aria-pressed="${db.program.soccer.includes(d)}">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]}</button>`).join('')}</div>
    <h2>Equipment</h2>${[['dumbbell', 'Dumbbells'], ['band', 'Resistance bands'], ['bar', 'Pull-up bar'], ['bench', 'Bench']].map(([k, t]) => `<label class="check"><input type="checkbox" id="eq-${k}" ${p.eq[k] ? 'checked' : ''}>${t}</label>`).join('')}
    <label for="weights">Dumbbell weights you own, in pounds</label><input id="weights" inputmode="text" value="${esc(p.weights)}" placeholder="10, 15, 20, 25, 30"><p class="muted">Suggestions then only use weights you have. Leave it empty for 5 lb steps.</p>
    <h2>Coach</h2>
    <label class="check"><input type="checkbox" id="voice" ${p.voice ? 'checked' : ''}>Speak form cues</label>
    <label class="check"><input type="checkbox" id="sound" ${p.sound ? 'checked' : ''}>Beep on every rep</label>
    <label class="check"><input type="checkbox" id="count" ${p.count ? 'checked' : ''}>Say the rep number too</label>
    ${canListen() ? `<label class="check"><input type="checkbox" id="listen" ${p.listen ? 'checked' : ''}>Answer the coach by voice</label><p class="muted">When I correct you and I'm wrong, say "that counted" or "that's wrong". <b>Chrome sends those few seconds of sound to Google</b> to turn them into words. Leave this off and nothing is sent: tap the button, or hold the rep still for 2 seconds.</p>${p.listen ? '<p><button data-act="listentest">Try it</button></p><p id="listenout" class="muted" role="status"></p>' : ''}` : ''}
    <p><button data-act="voicetest">Test the voice</button></p><p id="voiceout" class="muted" role="status"></p>
    ${Object.keys(db.fit).some((id) => BY_ID[id]) ? `<h2>What you taught the coach</h2>${Object.keys(db.fit).filter((id) => BY_ID[id]).map((id) => taught(BY_ID[id], true)).join('')}` : ''}
    <label for="ready">Time to get in position</label><select id="ready">${[5, 10, 15, 20].map((n) => `<option value="${n}" ${+p.ready === n ? 'selected' : ''}>${n} seconds</option>`).join('')}</select>
    <label for="facing">Camera</label><select id="facing"><option value="user" ${p.facing === 'user' ? 'selected' : ''}>Front, so you can see the screen</option><option value="environment" ${p.facing !== 'user' ? 'selected' : ''}>Back</option></select>
    <h2>Check the tracker</h2><p class="muted">Runs the pose tracker on a test photo, without the camera.</p><p><button data-act="selftest">Run the check</button></p><p id="testout" role="status"></p>
    <p class="muted">3D figure: TalktoFit 3D Exercises by Mustafa Cihat Aykaş, with gym benches from gym3d (both MIT). Instructions and the last few photos: Free Exercise DB, public domain. Pose tracking: Google MediaPipe. Font: Barlow. All free.</p><details><summary>Licenses</summary><pre id="lic"></pre></details>`;
  },
};
function changesCard(s) {
  if (s.part) return ''; const L = nextChanges(s, db.sessions, P()), row = (c) => `<li class="${c.kind}"><b>${esc(c.name)}</b><span>${esc(c.text)}</span></li>`;
  return `<div class="card pad"><h3>What changes next time</h3>${L.length ? `<ul class="next">${L.slice(0, 5).map(row).join('')}</ul>${L.length > 5 ? `<details><summary>${L.length - 5} more</summary><ul class="next">${L.slice(5).map(row).join('')}</ul></details>` : ''}` : '<p class="muted">Nothing. You did what was planned, so the plan carries on.</p>'}</div>`;
}
function detail(e) {
  const h = past(e.id, db.sessions), hid = P().hide.includes(e.id);
  return `<button class="quiet back" data-act="exback">${{ today: "Back to today's workout", plan: 'Back to your plan', workout: 'Back to your workout' }[ui.from] || 'Back to all exercises'}</button>${demo(e)}<h1>${esc(e.name)}</h1><p>${esc(e.muscles.join(', '))}</p>
  ${e.cam ? `<p>${camTag(e)}</p><p class="muted">${esc(TRACKERS[e.cam].view)}</p>` : `<p>${camTag(e)} <span class="muted">Log it by hand${e.load === 'time' ? ' or use the timer' : ''}.</span></p>`}
  <div class="row">${e.cam ? `<button data-act="tryex" data-id="${esc(e.id)}">${icon('cam')}Practice</button>` : ''}${!ui.from ? `<button data-act="add" data-id="${esc(e.id)}">Add to workout</button>` : ''}</div>
  ${taught(e)}<ol>${e.how.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>${h.length ? `<h2>Your last times</h2><ul>${h.slice(0, 5).map((x) => `<li>${day(x.when)}: ${x.sets.map((s) => esc(setText(e, s))).join(', ')}</li>`).join('')}</ul>` : ''}
  <label class="check"><input type="checkbox" id="hide" data-id="${esc(e.id)}" ${hid ? 'checked' : ''}>Never suggest this one</label>`;
}
// The sets of one exercise: goal and what he did. The first plan stays visible, crossed out, when the coach changes a set.
function setTable(e, it) {
  const L = repsOf(it), n = Math.max(it.sets, it.log.length), was = it.s0 || n, side = reps2(e) === 2 ? ' a side' : '', w = (x) => (e.load === 'time' || e.load === 'bw' ? '' : wText(e, x)), hasW = !!w(it.w);
  const row = (i) => { const s = it.log[i], b = it.base?.[i] ?? it.base?.at?.(-1), g = s ? s.aim ?? L[i] : L[i], cw = s ? s.w : it.w; if (i >= n) return `<tr class="off"><td>${i + 1}</td>${hasW ? '<td></td>' : ''}<td><s>${b ?? ''}</s></td><td>Not today</td></tr>`;
    return `<tr class="${s ? 'did' : i === it.log.length ? 'cur' : ''}"><td>${i + 1}</td>${hasW ? `<td>${it.w0 != null && it.w0 !== cw ? old(e.load === 'band' ? BANDS[it.w0] : it.w0) : ''}${w(cw)}</td>` : ''}<td>${b != null && b !== g ? old(b) : ''}${g}${side}</td><td>${s ? ` <button class="didb ${s.r >= g ? 'good' : ''}" data-act="editset" data-i="${i}" aria-label="Change set ${i + 1}">${s.r}</button><button class="quiet" data-act="undo" data-i="${i}" aria-label="Remove set ${i + 1}">${icon('close')}</button>` : i === it.log.length ? 'Now' : ''}</td></tr>`; };
  return `<table class="settab"><thead><tr><th>Set</th>${hasW ? '<th>Weight</th>' : ''}<th>${e.load === 'time' ? 'Goal, seconds' : 'Goal reps'}</th><th>You did</th></tr></thead><tbody>${Array.from({ length: Math.max(n, was) }, (_, i) => row(i)).join('')}</tbody></table>`;
}
const tempoLine = (t, order) => { const v = avgTempo(t), at = { lift: 0, hold: 1, lower: 2 }; return `<div class="tempo">${order.map((k) => `<div style="--c:${PHASE[k].c}"><b>${v[at[k]].toFixed(1)}s</b><span>${phaseName(k, order)}</span></div>`).join('')}</div>`; };
function weightStep(e, w, act, x = '') {
  if (e.load === 'bw' || e.load === 'time') return '';
  return `<div class="step"><button data-act="${act}" ${x} data-d="-1" aria-label="Lighter">−</button><b>${e.load === 'band' ? BANDS[w] || BANDS[0] : w + ' lb'}</b><button data-act="${act}" ${x} data-d="1" aria-label="Heavier">+</button><span class="muted">${e.load === 'db' ? 'in each hand' : e.load === 'band' ? 'band' : 'one dumbbell'}</span></div>`;
}
// A number he can step or type. act says what it changes; typed values go to TYPED[act].
const num = (act, v, unit, label, x = '') => `<div class="step"><button data-act="${act}" ${x} data-d="-1" aria-label="Less: ${label}">−</button><input class="num" type="number" inputmode="decimal" min="0" data-num="${act}" ${x} value="${v}" aria-label="${label[0].toUpperCase()}${label.slice(1)}"><button data-act="${act}" ${x} data-d="1" aria-label="More: ${label}">+</button><span class="muted">${unit}</span></div>`;
const unitOf = (e) => (e.load === 'time' ? 'seconds' : 'reps') + (reps2(e) === 2 ? ' each side' : '');
const weightNum = (e, w, act, x = '') => (e.load === 'db' || e.load === 'db1' ? num(act, w, e.load === 'db' ? 'lb in each hand' : 'lb, one dumbbell', 'pounds', x) : weightStep(e, w, act, x));
// What he really did in a set, open to change: the sets left follow it.
const didBox = (e, it, i) => `<div class="card pad did"><h3>Set ${i + 1}: what you did</h3>${weightNum(e, it.log[i].w, 'dw', `data-i="${i}"`)}${num('dr', it.log[i].r, unitOf(e), e.load === 'time' ? 'seconds' : 'reps', `data-i="${i}"`)}${it.log[i].cam && e.load !== 'time' ? `<p class="muted">${it.log[i].clean} of ${it.log[i].r} with good form</p>` : ''}</div>`;

// ---------- his own workout ----------
const AREAS = [['chest', 'Chest', ['push']], ['back', 'Back', ['hpull', 'vpull']], ['shoulders', 'Shoulders', ['vpush', 'delt']], ['biceps', 'Biceps', ['curl']], ['triceps', 'Triceps', ['tri']], ['core', 'Core', ['core']], ['legs', 'Legs', ['squat', 'hinge', 'lunge', 'calf']], ['cardio', 'Cardio', ['cardio']]];
const pickable = () => EXERCISES.filter((e) => e.pat !== 'warm' && allowed(e, P()) && e.eq.every((q) => P().eq[q]));
const lastOwn = () => { const s = [...db.sessions].filter((x) => x.own).sort((a, b) => b.start - a.start)[0], items = s?.items.filter((i) => BY_ID[i.ex] && allowed(BY_ID[i.ex], P())); return items?.length ? { items } : null; };
const ownItem = (id, sets = 3) => makeItem(BY_ID[id], db.sessions, P(), { sets });
function pickList() {
  const q = ui.bq.trim().toLowerCase(), all = pickable().filter((e) => !q || (e.name + ' ' + e.muscles.join(' ') + ' ' + PATTERNS[e.pat].label).toLowerCase().includes(q)), a = db.active, mine = (a ? a.items : db.own?.items || []).map((i) => i.ex);
  return AREAS.filter((x) => !ui.area || x[0] === ui.area).map(([, t, pats]) => { const L = pats.flatMap((p) => all.filter((e) => e.pat === p)).sort((x, y) => (y.plan || 0) - (x.plan || 0)); return L.length ? `<h2 class="area">${t}</h2><div class="pick">${L.map((e) => { const k = mine.indexOf(e.id); return `<button data-act="pick" data-id="${esc(e.id)}" class="${k >= 0 ? 'on' : ''}" aria-pressed="${k >= 0}">${thumb(e)}<span class="grow"><b>${esc(e.name)}</b><span class="muted">${esc(['dumbbell', 'band', 'bar', 'bench'].filter((z) => e.eq.includes(z)).map((z) => ({ dumbbell: 'Dumbbells', band: 'Band', bar: 'Pull-up bar', bench: 'Bench' })[z]).join(', ') || 'Body weight')}${e.cam ? ', camera coach' : ''}</span></span><i class="no ${k >= 0 ? 'ok' : ''}">${k >= 0 ? (a ? '✓' : k + 1) : '+'}</i></button>`; }).join('')}</div>` : ''; }).join('') || '<p class="muted">Nothing found. Try another word.</p>';
}
const drawPicks = () => { $('picks').innerHTML = pickList(); const n = db.own?.items.length || 0, b = $('nextb'); if (b) { b.disabled = !n; b.textContent = n ? `Next: ${few(n, 'exercise')}` : 'Pick at least one'; } };
const again0 = () => { commit(); const y = scrollY; render(); scrollTo(0, y); };
const setReps = (it, v) => { const r = Math.max(1, Math.min(300, Math.round(v) || 1)); it.reps = Array(Math.max(1, it.sets)).fill(r); it.target = r; };

// ---------- what he taught the coach ----------
const cueName = (e, k) => (k === 'lock' ? TRACKERS[e.cam].lock : k === 'fast' ? 'Slow down.' : k === 'shrink' ? 'Reps are getting shorter.' : CUE_TEXT[k]?.say || k);
function taught(e, named) {
  const f = db.fit[e.id]; if (!f || !e.cam) return '';
  return `<div class="card pad"><h3>${named ? esc(e.name) : 'What you taught the coach'}</h3><ul>${f.reach ? '<li>Your own full range counts here, even though it is shorter than usual.</li>' : ''}${(f.off || []).map((k) => `<li>I no longer say "${esc(cueName(e, k))}"</li>`).join('')}</ul><button data-act="unfit" data-id="${esc(e.id)}">Forget this</button></div>`;
}
const saveFit = (e, fit) => { if (fit) db.fit[e.id] = fit; else delete db.fit[e.id]; commit(); };

const moveW = (e, w, d) => (e.load === 'band' ? Math.max(0, Math.min(BANDS.length - 1, w + d)) : stepWeight(w, d, P()));

// ---------- the coach between sets ----------
const LOWER = (t) => t.replace(/ lb/g, ' pounds');
const feelRow = (s) => `<p class="muted ask">How was that set?</p><div class="feel" role="group" aria-label="How was that set?">${[['easy', 'Too easy'], ['ok', 'Just right'], ['hard', 'Too hard']].map(([v, t]) => `<button data-act="feel" data-v="${v}" class="${s.feel === v ? 'on' : ''}" aria-pressed="${s.feel === v}">${t}</button>`).join('')}</div>`;
// What the coach changed and why, how it felt, and the next set, which he can always change himself.
function coachBox(ch, it, next = true) {
  const e = BY_ID[it.ex], more = it.log.length < it.sets, s = it.log[it.log.length - 1];
  return `${s && next ? didBox(e, it, it.log.length - 1) : ''}${ch ? `<div class="coach ${ch.kind}"><p>${esc(ch.text)}</p><button class="quiet" data-act="keepit">Undo this</button></div>` : ''}${s ? feelRow(s) : ''}${next && more ? `<div class="card pad"><h3>Next: set ${it.log.length + 1}</h3>${weightNum(e, it.w, cam?.live ? 'cam-w' : 'w')}${num('aimr', aim(it), unitOf(e), 'reps next set')}</div>` : ''}`;
}
const refresh = () => { if (cam?.live && cam.phase === 'rest') panel(); else if (cam?.resting) restPanel(); if (!cam) render(); };
// A set was logged by hand or by the timer: decide, say it, rest.
function afterLog() {
  const a = db.active, it = item(); a.change = judge(a, P(), Date.now(), db.sessions); commit(); render(); if (a.change) talk(LOWER(a.change.say));
  if (it.log.length < it.sets) restOnly(it.pause || it.rest); else if (!a.change) toast('All sets done.');
}
// Decide again after he said how it felt or corrected the count, and move the rest timer with it.
function rejudge(edit, quiet) {
  const a = db.active, was = item().pause || item().rest; a.change = again(a, a.change, edit, P(), Date.now(), db.sessions); const it = item(); if (cam) { if (cam.item) cam.item = it; cam.until += ((it.pause || it.rest) - was) * 1000; }
  commit(); if (a.change && !quiet) talk(LOWER(a.change.say)); refresh();
}

// ---------- taps ----------
const item = () => db.active.items[db.active.cur], onIt = () => (cam?.mode === 'practice' ? cam.item : item());
const ACT = {
  go: (d) => { ui.ex = null; ui.from = ''; ui.week = 0; db.wrap = false; go(d.v); },
  own: () => { ui.ex = null; ui.from = ''; ui.bq = ''; ui.area = ''; go('build'); },
  area: (d) => { ui.area = d.k; render(); }, ownset: () => go('setup'),
  pick: (d) => {
    const a = db.active; if (a) { const k = a.items.findIndex((i) => i.ex === d.id); if (k < 0) { a.items.push({ ...ownItem(d.id), s0: 3, log: [] }); toast('Added to the end.'); } else if (k > a.cur && !a.items[k].log.length) a.items.splice(k, 1); else toast('That one is already in this workout.'); commit(); return drawPicks(); }
    const L = (db.own ??= { warm: false, items: [] }).items, k = L.findIndex((i) => i.ex === d.id); if (k < 0) L.push(ownItem(d.id)); else L.splice(k, 1); if (!L.length) db.own = null; commit(); drawPicks();
  },
  ownlast: () => { const l = lastOwn(); if (!l) return; db.own = { warm: false, items: l.items.map((i) => ownItem(i.ex, i.sets.length)) }; go('setup'); },
  ownup: (d) => { const L = db.own.items, i = +d.i; [L[i - 1], L[i]] = [L[i], L[i - 1]]; again0(); },
  owndrop: (d) => { db.own.items.splice(d.i, 1); if (!db.own.items.length) { db.own = null; return go('build'); } again0(); },
  os: (d) => { const it = db.own.items[d.i], r = it.reps[0]; it.sets = Math.max(1, Math.min(10, it.sets + +d.d)); setReps(it, r); again0(); },
  or: (d) => { const it = db.own.items[d.i]; setReps(it, it.reps[0] + +d.d * (BY_ID[it.ex].load === 'time' ? 5 : 1)); again0(); },
  ow: (d) => { const it = db.own.items[d.i]; it.w = moveW(BY_ID[it.ex], it.w, +d.d); again0(); },
  ownstart: () => {
    unlock(); const o = db.own; if (db.active || !o?.items.length) return; for (const it of o.items) setReps(it, it.reps[0]);
    db.active = { start: Date.now(), minutes: minutesOf({ warm: o.warm, items: o.items }), warm: o.warm, rir: 2, own: 1, name: 'Your own workout', change: null, items: o.items.map(({ from, note, ...i }) => ({ ...i, base: [...i.reps], w0: i.w, s0: i.sets, log: [] })), cur: 0 }; db.own = null; go('workout'); loadPose().catch(() => {});
  },
  editset: (d) => { ui.edit = ui.edit === +d.i ? -1 : +d.i; render(); },
  dr: (d) => { const it = onIt(); TYPED.dr(d, Math.max(0, it.log[d.i].r + +d.d * (BY_ID[it.ex].load === 'time' ? 5 : 1))); }, dw: (d) => { const it = onIt(); TYPED.dw(d, moveW(BY_ID[it.ex], it.log[d.i].w, +d.d)); },
  unfit: (d) => { delete db.fit[d.id]; again0(); toast('Forgotten. The coach is back to normal here.'); },
  'cam-wrong': (d) => wrong(d.k), 'cam-unwrong': () => unwrong(), 'cam-notfix': (d) => wrongAfter(d.k),
  listentest: async () => { unlock(); const o = $('listenout'); o.textContent = 'Listening. Say: that counted.'; const r = await listen(7000); if (!$('listenout')) return; $('listenout').textContent = r.ok ? `Heard "${r.heard}". That works.` : r.error ? voiceError(r.error) : r.heard ? `Heard "${r.heard}", which I don't take as an answer. Try "that counted".` : 'I heard nothing. Try again a little louder.'; },
  min: (d) => { db.minutes = Math.max(10, Math.min(90, cleanMinutes() + +d.d)); drawToday(); },
  open: (d) => { ui.open = ui.open === +d.i ? -1 : +d.i; $('planList').innerHTML = planList(db.plan); },
  peek: (d) => { ui.from = db.view; ui.y = scrollY; ui.ex = d.id; db.view = 'library'; commit(); render(); scrollTo(0, 0); },
  watch: () => $('show')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }),
  jump: (d) => { unlock(); db.active.cur = +d.i; go('workout'); },
  ses: (d) => { ui.ses = ui.ses === d.id ? '' : d.id; ui.confirm = ''; render(); },
  pw: (d) => { const it = db.plan.items[d.i]; it.w = moveW(BY_ID[it.ex], it.w, +d.d); drawToday(); },
  // A swap sticks: the same exercise takes that place in every workout of the plan.
  swap: (d) => {
    const it = db.plan.items[d.i], c = candidates(BY_ID[it.ex].pat, P()), inPlan = new Set(db.plan.items.map((x) => x.ex));
    const at = c.findIndex((e) => e.id === it.ex), next = [...c.slice(at + 1), ...c.slice(0, Math.max(0, at))].find((e) => !inPlan.has(e.id));
    if (!next) return toast('Nothing else fits your equipment for this area.');
    if (it.slot) { const S = { ...db.program.swap }; if (next.id === it.slot) delete S[it.slot]; else S[it.slot] = next.id; db.program.swap = S; }
    db.plan.items[d.i] = { ...makeItem(next, db.sessions, P(), { sets: it.sets, rest: it.rest }), t: it.t, ...(it.slot ? { slot: it.slot } : {}), ...(it.fin ? { fin: 1 } : {}) }; db.plan.key = planKey(); drawToday(); if (it.slot) toast('Swapped here and in the rest of your plan.');
  },
  sets: (d) => { const it = db.plan.items[d.i]; it.sets = Math.max(1, Math.min(8, it.sets + +d.d)); delete it.plan; drawToday(); },
  drop: (d) => { db.plan.items.splice(d.i, 1); ui.open = -1; drawToday(); },
  add: (d) => {
    const it = makeItem(BY_ID[d.id], db.sessions, P());
    if (db.active) { db.active.items.push(it); toast('Added to the end of your workout.'); commit(); } else { ensurePlan().items.push(it); ui.ex = null; ui.from = ''; go('today'); toast('Added to the end of this workout.'); }
  },
  week: (d) => { ui.week = +d.n; const y = scrollY; render(); scrollTo(0, y); },
  soccer: (d) => { const L = db.program.soccer, n = +d.d; db.program.soccer = L.includes(n) ? L.filter((x) => x !== n) : [...L, n]; commit(); const y = scrollY; render(); scrollTo(0, y); },
  askrestart: () => { ui.confirm = 'restart'; render(); }, restart: () => { db.program.start = Date.now(); ui.confirm = ''; ui.week = 0; go('plan'); toast('Back to week 1, workout 1. Your weights are kept.'); },
  start: () => { unlock(); if (db.active) return go('workout'); db.active = { start: Date.now(), minutes: db.plan.minutes, warm: db.plan.warm, rir: db.plan.rir, n: db.plan.n, name: db.plan.name, change: null, items: db.plan.items.map((i) => ({ ...i, s0: i.sets, log: [] })), cur: 0 }; db.plan = null; go('workout'); loadPose().catch(() => {}); },
  resume: () => { unlock(); go('workout'); },
  skipwarm: () => { db.active.warm = false; commit(); render(); },
  warm: () => { unlock(); warmup(); },
  w: (d) => { const it = item(); it.w = moveW(BY_ID[it.ex], it.w, +d.d); commit(); render(); if (cam?.resting) restPanel(); },
  hand: (d) => { const it = item(), st = BY_ID[it.ex].load === 'time' ? 5 : 1; it.hand = Math.max(0, (it.hand ?? aim(it)) + st * +d.d); commit(); render(); },
  logset: () => { unlock(); const it = item(), r = it.hand ?? aim(it); if (!r) return toast('Enter at least 1.'); it.log.push({ w: it.w, r }); delete it.hand; afterLog(); },
  undo: (d) => { ui.edit = -1; item().log.splice(d.i, 1); db.active.change = null; commit(); render(); },
  prev: () => { ui.edit = -1; db.active.cur--; go('workout'); }, next: () => { const it = item(); if (!it.log.length) it.skip = 1; ui.edit = -1; db.active.cur++; go('workout'); },
  finish: (d) => { const a = db.active, none = !a.items.some((i) => i.log.length); if (none || (!d?.sure && leftText(a))) { ui.confirm = none ? 'finish' : 'early'; render(); $('ask')?.scrollIntoView?.({ block: 'center' }); return; } finish(); },
  discard: () => { db.active = null; go('today'); }, unconfirm: () => { ui.confirm = ''; render(); },
  feel: (d) => rejudge((x) => { if (x.feel === d.v) delete x.feel; else x.feel = d.v; }),
  keepit: () => { const a = db.active; if (!a.change?.undo) return; undo(a, a.change); a.change = null; if (cam?.item) cam.item = a.items[a.cur]; commit(); toast('Back to the plan. I leave this exercise as it is.'); refresh(); },
  aimr: (d) => { const it = item(), k = it.log.length, e = BY_ID[it.ex], v = Math.max(1, aim(it) + +d.d * (e.load === 'time' ? 5 : 1)); it.reps = Array.from({ length: Math.max(it.sets, k + 1) }, (_, i) => (i < k ? it.log[i].aim ?? it.log[i].r : v)); it.target = v; commit(); refresh(); },
  timer: () => { unlock(); timerSet(); },
  cam: () => { unlock(); const it = item(); if (it.hand) { it.reps = Array.from({ length: Math.max(it.sets, it.log.length + 1) }, (_, i) => (i === it.log.length ? it.hand : it.log[i]?.aim ?? it.reps?.[i] ?? it.reps?.at(-1) ?? it.target)); delete it.hand; commit(); } ui.edit = -1; openCam({ mode: 'workout' }); },
  tryex: (d) => { unlock(); openCam({ mode: 'practice', ex: d.id }); },
  ex: (d) => { ui.ex = d.id; render(); scrollTo(0, 0); }, exback: () => { const v = ui.from, y = ui.y; ui.ex = null; ui.from = ''; if (v) { db.view = v; commit(); } render(); if (v) scrollTo(0, y || 0); },
  askdel: (d) => { ui.confirm = d.id; render(); },
  delses: (d) => { db.sessions = db.sessions.filter((s) => s.id !== d.id); ui.confirm = ''; commit(); render(); },
  copy: () => navigator.clipboard.writeText(backup()).then(() => toast('Copied. Paste it somewhere safe, like Google Keep.'), () => toast('Copying was blocked here.')),
  download: () => { const filename = `workout-history-${new Date().toLocaleDateString('en-CA')}.json`; if (!downloads) { const l = document.createElement('a'); l.href = URL.createObjectURL(new Blob([backup()], { type: 'application/json' })); l.download = filename; l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 9000); return toast('Saved to your downloads.'); } downloads.save({ filename, data: backup() }).then(() => toast('Saved.'), () => toast('The download was cancelled.')); },
  restore: () => restore($('restore').value),
  paste: () => navigator.clipboard.readText().then(restore, () => toast('Chrome did not allow pasting. Use History, then Backup.')),
  install: () => window.pwa?.ask?.(),
  selftest,
  voicetest: async () => {
    unlock(); heard.by = ''; const out = $('voiceout'); out.textContent = 'You should hear a buzz, then "Chest up."'; beep.bad(); await new Promise((f) => setTimeout(f, 450)); say('Chest up.');
    for (let i = 0; i < 60 && !heard.by; i++) await new Promise((f) => setTimeout(f, 100));
    if ($('voiceout')) $('voiceout').textContent = heard.by ? `Spoken by ${heard.by}. If you heard nothing, turn up the media volume.` : 'No voice answered. Turn up the media volume and check that Google text-to-speech is on.';
  },
  'cam-close': () => closeCam(), 'cam-end': () => endSet(), 'cam-now': () => { cam.until = 0; }, 'cam-more': () => { cam.until += 30000; },
  'cam-flip': () => { P().facing = P().facing === 'user' ? 'environment' : 'user'; commit(); startStream(); },
  'cam-mute': (d, b) => { P().voice = !P().voice; if (!P().voice) hush(); commit(); b.innerHTML = icon(P().voice ? 'voice' : 'mute'); b.setAttribute('aria-label', P().voice ? 'Mute voice' : 'Turn voice on'); },
  'cam-w': (d) => { cam.item.w = moveW(cam.e, cam.item.w, +d.d); commit(); panel(); },
  'cam-rep': (d) => { const R = cam.replay; if (R?.times[d.i]) { R.t = R.times[d.i].t0; R.hold = 0; } },
  'cam-again': () => countdown(), 'cam-retry': () => begin(),
};
// Typed numbers. Each gets the button's data and the new value.
const pounds = (v, was) => (v > 0 && v < 400 ? Math.round(v * 2) / 2 : was), whole = (v, was, lo = 1) => (v >= lo && v <= 300 ? Math.round(v) : was);
const TYPED = {
  w: (d, v) => { const it = item(); it.w = pounds(v, it.w); commit(); render(); if (cam?.resting) restPanel(); }, hand: (d, v) => { const it = item(); it.hand = whole(v, aim(it), 0); commit(); render(); },
  os: (d, v) => { const it = db.own.items[d.i], r = it.reps[0]; it.sets = Math.min(10, whole(v, it.sets)); setReps(it, r); again0(); }, or: (d, v) => { const it = db.own.items[d.i]; setReps(it, whole(v, it.reps[0])); again0(); }, ow: (d, v) => { const it = db.own.items[d.i]; it.w = pounds(v, it.w); again0(); },
  aimr: (d, v) => ACT.aimr({ d: (whole(v, aim(item())) - aim(item())) / (BY_ID[item().ex].load === 'time' ? 5 : 1) }), 'cam-w': (d, v) => { cam.item.w = pounds(v, cam.item.w); commit(); panel(); },
  // What he did in a set. The last one decides the sets left again; an earlier one is only put right.
  dr: (d, v) => fixSet(+d.i, (s) => { s.r = whole(v, s.r, 0); if (s.cam) s.clean = Math.min(s.clean, s.r); }), dw: (d, v) => fixSet(+d.i, (s) => { s.w = BY_ID[onIt().ex].load === 'band' ? v : pounds(v, s.w); }),
};
function fixSet(i, edit) {
  if (cam?.mode === 'practice') { edit(cam.item.log[i]); return panel(); } const it = item();
  if (i === it.log.length - 1) { ui.edit = ui.edit >= 0 ? i : -1; return rejudge(edit, true); } edit(it.log[i]); commit(); refresh();
}
document.addEventListener('change', (ev) => { const n = ev.target.dataset?.num, v = parseFloat(ev.target.value); if (!n || !TYPED[n]) return;
  const d = { ...ev.target.dataset }, run = () => TYPED[n](d, Number.isFinite(v) ? v : -1); if (down) typed = run; else run();
});
// Tapping a button right after typing: take the number first, then the tap. Redrawing in between would swallow the tap.
let down = false, typed = null; const settle = () => { const f = typed; typed = null; f?.(); };
document.addEventListener('pointerdown', () => { down = true; }, true); for (const k of ['pointerup', 'pointercancel']) document.addEventListener(k, () => { down = false; setTimeout(settle, 400); }, true);
document.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.dataset?.num) ev.target.blur(); });
document.addEventListener('click', (ev) => { const b = ev.target.closest('[data-act]'); settle(); if (b) ACT[b.dataset.act]?.(b.dataset, b); });
document.addEventListener('input', (ev) => {
  const { id, value, checked, dataset } = ev.target, p = P();
  if (['ft', 'in', 'lb', 'weights', 'facing', 'exp'].includes(id)) p[id] = value;
  else if (id === 'ready') p.ready = +value;
  else if (['voice', 'sound', 'count', 'legs'].includes(id)) p[id] = checked;
  else if (id === 'listen') { p.listen = checked; commit(); const y = scrollY; render(); scrollTo(0, y); return; }
  else if (id === 'ownwarm') { if (db.own) db.own.warm = checked; }
  else if (id === 'bq') { ui.bq = value; drawPicks(); return; }
  else if (id.startsWith('eq-')) p.eq[id.slice(3)] = checked;
  else if (id === 'hide') p.hide = checked ? [...new Set([...p.hide, dataset.id])] : p.hide.filter((x) => x !== dataset.id);
  else if (id === 'pat' || id === 'eq') { ui[id] = value; return render(); }
  else if (id === 'trend') { ui.trend = value; return render(); }
  else if (id === 'q') { ui.q = value; render(); const q = $('q'); q.focus(); q.setSelectionRange(value.length, value.length); return; }
  else return;
  commit();
});
const backup = () => JSON.stringify({ app: 'workout-coach', profile: db.profile, sessions: db.sessions, program: db.program, minutes: db.minutes, fit: db.fit });
function restore(text) {
  let d; try { d = JSON.parse(text); if (!Array.isArray(d.sessions)) throw 0; } catch { return toast('That does not look like a copy from this app.'); }
  const c = clean({ v: 3, ...d }), have = new Set(db.sessions.map((s) => s.id)), add = c.sessions.filter((s) => !have.has(s.id)), fresh = !db.sessions.length;
  db.sessions.push(...add); if (!+P().lb && +c.profile.lb) db.profile = c.profile; db.fit = { ...c.fit, ...db.fit }; if (fresh && d.program) { db.program = c.program; if (+d.minutes) db.minutes = +d.minutes; }
  commit(); render(); toast(add.length ? `Brought back ${add.length} workout${add.length === 1 ? '' : 's'}.` : 'Your profile is here. There were no new workouts to bring back.');
}
let downloads = null; window.claude?.use?.('downloads').then((d) => { downloads = d; if (d && $('dl')) $('dl').hidden = false; }).catch(() => {});

// Under a third of the sets done: it is saved, but this workout stays next.
const isPart = (a) => !a.own && a.items.reduce((n, i) => n + i.log.length, 0) * 3 < a.items.reduce((n, i) => n + (i.s0 || i.sets), 0);
function leftText(a) { const m = missed(a), k = a.items.reduce((n, i) => n + (i.skip ? 0 : Math.max(0, i.sets - i.log.length)), 0); if (!k) return ''; return a.own ? 'What you did is saved.' : isPart(a) ? 'What you did is saved, and this workout stays next.' : m.length ? `${m.map((x) => BY_ID[x.ex].name).slice(0, 2).join(' and ').replace(/ and (.)/, (q, c) => ` and ${c.toLowerCase()}`)} will move into your next workout.` : 'What you did is saved.'; }
function finish() {
  const a = db.active, id = String(a.start), part = isPart(a), miss = part || a.own ? [] : missed(a);
  if (!a.own) db.program.start ??= a.start;
  db.sessions.push({ id, start: a.start, end: Date.now(), minutes: a.minutes, ...(a.own ? { own: 1 } : Number.isInteger(a.n) ? { n: a.n, name: a.name } : {}), ...(part ? { part: 1 } : {}), ...(miss.length ? { miss } : {}), items: a.items.map((i) => ({ ex: i.ex, sets: i.log.filter((s) => s.r > 0) })).filter((i) => i.sets.length) });
  db.active = null; db.lastDone = id; ui.confirm = ''; db.wrap = planState(db.sessions, db.program).over; if (db.wrap) db.program.start = Date.now();
  ding('done'); talk(part ? 'Saved.' : 'Workout saved. Nice work.'); go('summary');
}

// ---------- the full-screen coach: camera sets, timers, rests ----------
let cam = null, wake = null;
const keepAwake = async () => { try { wake = await navigator.wakeLock.request('screen'); } catch { wake = null; } };
document.addEventListener('visibilitychange', () => { if (cam && document.visibilityState === 'visible') { keepAwake(); if (cam.live && cam.stream && !cam.stream.getVideoTracks().some((t) => t.readyState === 'live')) startStream(); } });
const btn = (act, t, c = '', x = '') => `<button data-act="${act}" class="${c}" ${x}>${t}</button>`;
const msg = (t) => { if ($('camMsg').textContent !== t) $('camMsg').textContent = t; };

const tools = () => btn('cam-flip', icon('flip'), 'sq', 'aria-label="Flip camera"') + btn('cam-mute', icon(P().voice ? 'voice' : 'mute'), 'sq', `aria-label="${P().voice ? 'Mute voice' : 'Turn voice on'}"`);
function openPanel(o) {
  cam = { token: Symbol(), phase: 'load', until: 0, ...o }; $('cam').hidden = false; $('camCue').textContent = ''; msg(''); keepAwake();
  $('stage').style.display = ''; $('video').hidden = !o.live; $('skel').hidden = !o.live; $('camCount').hidden = !o.live; $('camPhase').hidden = true; $('cam').className = o.live ? 'live' : 'still';
}
function closeCam() {
  if (!cam) return;
  cam.stream?.getTracks().forEach((t) => t.stop()); $('video').srcObject = null; dropReplay(cam); cam = null; stopListening(); hush(); wake?.release?.().catch(() => {}); wake = null;
  $('cam').hidden = true; render();
}
// Counts down on screen; `at` runs on each whole second left. Resolves false if the screen was closed.
async function wait(sec, at) {
  const me = cam; me.until = Date.now() + sec * 1000; let shown = null;
  while (cam === me && Date.now() < me.until) { if (document.activeElement?.dataset?.num) me.until = Math.max(me.until, Date.now() + 3000); // he is typing, so the rest waits
    const left = Math.ceil((me.until - Date.now()) / 1000); if (left !== shown) { shown = left; at(left); } await new Promise((r) => setTimeout(r, 100)); }
  return cam === me;
}
async function warmup() {
  openPanel({ live: false });
  const W = warmupFor(P());
  for (const [k, id] of W.entries()) {
    const e = BY_ID[id]; $('camName').textContent = 'Warm-up'; $('camSet').textContent = `${k + 1} of ${W.length}`; msg(e.name); talk(e.name);
    $('camPanel').innerHTML = `${demo(e)}<p class="big" id="left"></p><p class="muted">${esc(e.how.slice(0, 2).join(' '))}</p>${btn('cam-now', 'Next move')}`;
    if (!await wait(e.load === 'time' ? 33 : 35, (n) => { $('left').textContent = mmss(n); if (n <= 3) ding('tick'); })) return;
    ding('go');
  }
  db.active.warm = false; commit(); talk('Warm-up done.'); closeCam();
}
const restPanel = () => { const it = item(), old = $('left')?.textContent || ''; $('camPanel').innerHTML = `<p class="big" id="left">${old}</p>${coachBox(db.active.change, it)}<div class="row foot">${btn('cam-now', 'Skip rest', 'main')}${btn('cam-more', '+30s')}</div>`; };
async function restOnly(sec) {
  const it = item(), e = BY_ID[it.ex], n = it.log.length + 1; openPanel({ live: false, resting: true }); $('camName').textContent = 'Rest'; $('camSet').textContent = `Next: set ${n} of ${it.sets}`; msg(e.name); restPanel();
  if (!await wait(sec, (k) => { $('left').textContent = mmss(k); if (k === 10) talk('Ten seconds.'); if (k <= 3) ding('tick'); })) return;
  const now = item(); ding('go'); if (now.log.length < now.sets) talk(`Set ${n}. ${targetText(e, aim(now))}.`); closeCam();
}
async function timerSet() {
  const it = item(), e = BY_ID[it.ex]; openPanel({ live: false }); const me = cam;
  for (const side of reps2(e) === 2 ? [1, 2] : [0]) {
    $('camName').textContent = e.name; $('camSet').textContent = `Set ${it.log.length + 1} of ${it.sets}${side ? `, side ${side}` : ''}`; msg('Get ready');
    $('camPanel').innerHTML = `${demo(e)}<p class="big" id="left"></p>${btn('cam-now', 'Skip ahead')}`; talk(side === 2 ? 'Other side.' : `${e.name}. Get ready.`);
    if (!await wait(side === 2 ? 5 : 8, (n) => { $('left').textContent = n; if (n <= 3) ding('tick'); })) return;
    ding('go'); msg('Go'); const t0 = Date.now();
    const goal = aim(it); if (!await wait(goal, (n) => { $('left').textContent = n; if (n === 10 && goal > 15) talk('Ten seconds left.'); if (n <= 3) ding('tick'); })) return;
    me.did = Math.min(goal, Math.round((Date.now() - t0) / 1000));
  }
  ding('done'); if (me.did > 0) it.log.push({ w: 0, r: me.did }); closeCam(); if (me.did > 0) afterLog(); else commit();
}

// Camera sets. phase: load -> ready (countdown) -> live (coach running) -> rest -> ready ...
function openCam({ mode, ex }) {
  const it = mode === 'workout' ? item() : { ...makeItem(BY_ID[ex], db.sessions, P(), { sets: 1 }), log: [] };
  openPanel({ live: true, mode, item: it, e: BY_ID[it.ex] }); begin();
}
async function begin() {
  const me = cam; me.phase = 'load'; heading(); msg('Loading the coach…'); $('camPanel').innerHTML = '';
  if (!await startStream()) return;
  try { me.pose = await loadPose((p) => { if (cam === me && me.phase === 'load') msg(`Loading the coach… ${Math.round(p * 100)}%${p < 1 ? '. About 20 MB the first time.' : ''}`); }); }
  catch (err) { if (cam !== me) return; msg("The coach didn't load."); $('camPanel').innerHTML = `<p>Check your connection, then try again. You can still log sets by hand.</p><p class="muted">${esc(err?.message || err)}</p><div class="row">${btn('cam-retry', 'Try again', 'main')}</div>`; return; }
  if (cam !== me) return;
  loop(me); countdown();
}
async function startStream() {
  const me = cam; if (!me) return false; me.stream?.getTracks().forEach((t) => t.stop());
  const fail = (t, more) => { if (cam === me) { msg(t); $('camPanel').innerHTML = `<p>${more}</p><div class="row">${btn('cam-retry', 'Try again', 'main')}</div>`; } return false; };
  if (!navigator.mediaDevices?.getUserMedia) return fail('No camera here.', hosted ? 'This browser gives the app no camera. Open it in Chrome.' : 'Open this page in Chrome on your phone. The camera does not work inside the Claude app.');
  try { me.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: P().facing, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } } }); }
  catch (err) {
    if (err.name === 'NotFoundError') return fail('No camera found.', 'This device has no camera the page can use.');
    if (err.name === 'NotReadableError') return fail('The camera is busy.', 'Close any other app that is using the camera, then try again.');
    return fail('The camera is not allowed yet.', hosted ? 'Tap Try again and choose Allow. If it does not ask, hold the app icon, open App info, then Permissions, and allow the camera.' : 'Open this page in Chrome on your phone, not in the Claude app. Tap Try again and choose Allow. The page may reload once after you allow it; then start again.');
  }
  if (cam !== me) { me.stream.getTracks().forEach((t) => t.stop()); return false; }
  $('stage').classList.toggle('mirror', P().facing === 'user'); const v = $('video'); v.srcObject = me.stream; try { await v.play(); } catch {}
  return cam === me;
}
function heading() {
  const { e, item: it, mode } = cam; $('camName').textContent = e.name; $('camSet').textContent = mode === 'practice' ? 'Practice' : `Set ${Math.min(it.log.length + 1, it.sets)} of ${it.sets}`;
  $('camReps').textContent = '0'; $('camGoal').textContent = `of ${e.load === 'time' ? aim(it) + 's' : aim(it) * reps2(e)}`;
}
async function countdown() {
  const me = cam, { e, item: it } = me; me.phase = 'ready'; me.coach = null; dropReplay(me); $('video').hidden = false; $('cam').className = 'live'; ring(0, 'rest'); $('camPhase').hidden = true; heading(); cueText('');
  const first = me.intro !== e.id; me.intro = e.id;
  if (first) talk(`${e.name}. ${targetText(e, aim(it))}${loadText(e, it.w) && e.load !== 'bw' ? ', ' + loadText(e, it.w).replace(' lb', ' pounds') : ''}. ${TRACKERS[e.cam].view}`); else talk(`Set ${it.log.length + 1}, ${targetText(e, aim(it))}. Get in position.`);
  $('camPanel').innerHTML = `<p>${esc(TRACKERS[e.cam].view)}</p>${wake ? '' : '<p class="muted">I could not keep your screen on. Set the phone\'s screen timeout to 10 minutes.</p>'}<div class="row">${btn('cam-now', 'Start now', 'main')}${tools()}</div>`;
  if (!await wait(first ? +P().ready || 10 : 5, (n) => { msg(`Get in position. ${n}`); if (n <= 3) ding('tick'); }) || cam.phase !== 'ready') return;
  startCoach();
}
function startCoach() {
  const { e, item: it } = cam, both = reps2(e) === 2;
  cam.coach = new Coach(e.cam, { target: e.load === 'time' ? aim(it) : aim(it) * reps2(e), heightIn: inches(), switchAt: e.side ? aim(it) : 0, perSide: both, fit: db.fit[e.id] }); cam.coach.t = trackerFor(e); cam.fix = cam.done = null; cam.asked = 0;
  cam.phase = 'live'; cam.saidStatus = 0; msg('');
  cam.frames = []; cam.shown = '';
  $('camPanel').innerHTML = `<div id="fixbox"></div>${cam.coach.t.hold ? '' : graphBox(cam.coach)}<div class="row foot">${btn('cam-end', 'End set', 'main')}${tools()}</div>`; $('camPhase').hidden = !!cam.coach.t.hold; fixBox();
}

// ---------- telling the coach it is wrong, during the set ----------
// One big button for the last thing it corrected. Hands full: hold the rep still for 2 seconds, or answer by voice if he turned that on.
function fixBox() {
  const b = $('fixbox'), f = cam?.fix, d = cam?.done; if (!b) return; const hold = cam.coach.t.hold, was = d ? `<div class="coach up"><p>${esc(d.text)}</p><button class="quiet" data-act="cam-unwrong">Undo</button></div>` : '';
  b.innerHTML = !f ? was || `<p class="muted fixhint">If I correct you and I'm wrong, tell me. A button shows up here.</p>`
    : `<button class="main wrongb" data-act="cam-wrong" data-k="${f.key}">${f.key === 'short' ? 'That rep counted' : `That's wrong<small>Stop saying "${esc(f.text)}"</small>`}</button><p class="muted fixhint">${f.key === 'short' && !hold ? `Hands full? Hold your next rep still for 2 seconds${P().listen ? ', or say "that counted"' : ''}.` : P().listen ? 'Or say "that\'s wrong".' : ''}</p>${was}`;
}
function wrong(k) { const me = cam; if (!me?.coach || me.phase !== 'live') return; stopListening(); const ev = me.coach.wrong(k); if (!ev.length) { me.fix = null; return fixBox(); } onEvents(ev, performance.now()); }
function unwrong() { const me = cam, f = me?.done; if (!f) return; me.coach.unteach(f.before); me.done = null; saveFit(me.e, me.coach.fit); $('camReps').textContent = me.coach.reps; me.fix = null; fixBox(); toast('Back to how I judged it before.'); }
const voiceError = (e) => ({ 'not-allowed': 'Chrome has no permission for the microphone. Allow it in the app\'s permissions, then try again.', 'service-not-allowed': 'This browser does not allow voice answers.', network: 'No connection, so I could not understand you.', none: 'This browser cannot do this.' })[e] || 'Listening did not start. Try again.';
// Listens for a few seconds once the coach has finished its own sentence.
async function askVoice(me) {
  if (!P().listen || me.asked >= 4) return; const turn = (me.turn = (me.turn || 0) + 1), fix = me.fix, mine = () => cam === me && me.phase === 'live' && me.turn === turn && me.fix === fix; stopListening();
  await new Promise((r) => setTimeout(r, 400)); for (let i = 0; i < 50 && mine() && window.speechSynthesis?.speaking; i++) await new Promise((r) => setTimeout(r, 100));
  if (!mine()) return; me.asked++; const r = await listen(6000); if (!mine()) return; if (r.ok) wrong(fix.key); else if (r.error === 'not-allowed' || r.error === 'service-not-allowed') { me.asked = 9; toast(voiceError(r.error)); }
}
// The same between sets, for anything on the "fix next set" list.
function wrongAfter(k) {
  const me = cam, c = me?.coach; if (!c || me.phase !== 'rest') return; const ev = c.wrong(k)[0]; if (!ev) return; saveFit(me.e, c.fit); const r = { type: 'end', ...c.summary() };
  if (me.nothing) { if (r.reps) return setDone(r); me.probs = problems(me.e.cam, r.faults).slice(0, 4); return panel(); }
  me.probs = problems(me.e.cam, r.faults).slice(0, 4); if (me.replay) startReplay(me); const two = reps2(me.e) === 2 && me.e.load !== 'time' ? 2 : 1, fix = (s) => { s.r += Math.round(ev.added / two); s.clean = Math.min(s.r, Math.round(r.clean / two)); s.faults = r.faults; if (r.tempo?.length) s.tempo = r.tempo; };
  toast(ev.added ? `Counted ${few(ev.added, 'more rep')}.` : "OK, I won't say that here again."); if (me.mode === 'workout') return rejudge(fix, true); fix(me.item.log.at(-1)); panel();
}
let cueT; function cueText(t, fix) { const el = $('camCue'); el.textContent = ''; el.className = fix ? 'fix' : ''; $('stage').classList.toggle('fix', !!fix && !!t); clearTimeout(cueT); if (t) { const s = document.createElement('span'); s.textContent = t; el.append(s); cueT = setTimeout(() => cueText(''), fix ? 3600 : 2200); } }

// Graph, legend and rep table. The columns run in the order the rep happens.
const graphBox = (c) => `<div class="graph"><div class="ghead"><b>${c.plot[0]}</b><span>inches</span></div><canvas id="plot"></canvas><div class="keys">${c.order.map((k) => `<span><i style="background:${PHASE[k].c}"></i>${phaseName(k, c.order)}</span>`).join('')}</div></div>
  <table class="reps"><thead><tr><th>Rep</th>${c.order.map((k) => `<th>${phaseName(k, c.order)}</th>`).join('')}</tr></thead><tbody id="reprows"></tbody></table>`;
function repRows(c, times, all, at = -1) {
  const from = all ? 0 : Math.max(0, times.length - 3), rows = times.slice(from).map((t, i) => { const k = from + i, bad = c.log[k]?.faults.length; return `<tr ${all ? `data-act="cam-rep" data-i="${k}"` : ''} class="${k === at ? 'at' : ''}"><td>${k + 1}${bad ? '<em title="Form problem">!</em>' : ''}</td>${c.order.map((p) => `<td style="color:${PHASE[p].c}">${t[p].toFixed(1)}s</td>`).join('')}</tr>`; }).join('');
  return rows || `<tr class="none"><td colspan="4">Your first rep shows up here</td></tr>`;
}
const RING = 2 * Math.PI * 54;
function ring(p, ph) { const c = $('camRing'); c.style.strokeDasharray = RING; c.style.strokeDashoffset = RING * (1 - Math.max(0, Math.min(1, p))); c.style.stroke = p >= 0.93 ? PHASE.hold.c : PHASE[ph].c; }
function phaseLabel(ph, sec, order) { const el = $('camPhase'), on = ph !== 'rest'; el.classList.toggle('dim', !on); el.style.color = PHASE[ph].c; el.firstElementChild.textContent = on ? phaseName(ph, order) : 'Ready'; el.lastElementChild.textContent = on ? sec.toFixed(1) : ''; }

function liveView(me, now) {
  const c = me.coach; if (c.t.hold) { ring(c.held / 1000 / c.target, 'hold'); return; }
  ring(c.p, c.live.phase); phaseLabel(c.phase === 'go' ? c.live.phase : 'rest', c.live.sec, c.order);
  if (c.phase !== 'go' || !c.trace.length || !$('plot')) return;
  const times = c.repTimes(), a = c.trace[0].t, t0 = Math.max(a, now - 9000);
  drawGraph($('plot'), { trace: c.trace, times, t0, t1: t0 + 10000, now, bad: c.log.map((r) => r.faults.length) });
  if (now - (me.rowsAt || 0) > 250) { me.rowsAt = now; const h = repRows(c, times, false); if (h !== me.shown) { me.shown = h; $('reprows').innerHTML = h; } }
}

// Keeps small pictures of the set in memory for the replay. They are never saved and go when the next set starts.
const shot = document.createElement('canvas');
function capture(me, v, n, now) {
  if (now - (me.shotAt || 0) < 100 || me.frames.length >= 1200) return; me.shotAt = now;
  const f = { t: now, n: n && n.map((q) => ({ x: q.x, y: q.y, visibility: q.visibility })) }; me.frames.push(f);
  const k = 300 / Math.max(v.videoWidth, v.videoHeight); shot.width = v.videoWidth * k; shot.height = v.videoHeight * k; const g = shot.getContext('2d'); g.drawImage(v, 0, 0, shot.width, shot.height);
  shot.toBlob?.((b) => { if (!b || cam !== me) return; f.url = URL.createObjectURL(b); f.im = new Image(); f.im.src = f.url; }, 'image/jpeg', 0.65);
}
function dropReplay(me) { me.frames?.forEach((f) => f.url && URL.revokeObjectURL(f.url)); me.frames = []; me.replay = null; }

function startReplay(me) {
  const c = me.coach; if (c.t.hold || !c.trace.length || !me.frames.length) return;
  const times = c.repTimes(), first = times[0]?.t0 ?? c.trace[0].t, last = times.length ? times[times.length - 1].t1 : c.trace[c.trace.length - 1].t;
  me.replay = { times, t0: Math.max(c.trace[0].t, first - 400), t1: last + 500, t: first - 400, at: performance.now(), hold: 0 }; $('video').hidden = true; $('cam').className = 'live review';
}
function replayStep(me, now, cv, g) {
  const R = me.replay, c = me.coach, dt = Math.min(100, now - R.at); R.at = now;
  if (!R.drag && now > R.hold) R.t += dt; if (R.t > R.t1) R.t = R.t0;
  let f = me.frames[0]; for (const q of me.frames) if (q.t <= R.t) f = q; else break;
  let q = c.trace[0]; for (const x of c.trace) if (x.t <= R.t) q = x; else break;
  const im = f.im?.complete && f.im.naturalWidth ? f.im : null; if (im && (cv.width !== im.naturalWidth || cv.height !== im.naturalHeight)) { cv.width = im.naturalWidth; cv.height = im.naturalHeight; }
  g.clearRect(0, 0, cv.width, cv.height); if (im) g.drawImage(im, 0, 0); draw(g, cv, f.n, false, q.ph, c, true);
  const k = R.times.findIndex((t) => R.t >= t.t0 && R.t <= t.t1), T = R.times[k]; ring(q.p, q.ph);
  let from = R.t; for (let i = c.trace.indexOf(q); i >= 0 && c.trace[i].ph === q.ph; i--) from = c.trace[i].t; phaseLabel(T ? q.ph : 'rest', (R.t - from) / 1000, c.order); $('camReps').textContent = k >= 0 ? k + 1 : $('camReps').textContent;
  if ($('plot')) R.map = drawGraph($('plot'), { trace: c.trace, times: R.times, t0: R.t0, t1: R.t1, now: R.t, bad: c.log.map((r) => r.faults.length) });
  if (k !== R.k && $('reprows')) { R.k = k; [...$('reprows').children].forEach((row, i) => row.classList.toggle('at', i === k)); }
}
// Drag along the graph to scrub through the set.
document.addEventListener('pointerdown', (ev) => {
  const R = cam?.replay; if (!R?.map || ev.target.id !== 'plot') return; const el = ev.target; R.drag = true;
  const mv = (e) => { R.t = R.map.time(e.clientX - el.getBoundingClientRect().left); }; mv(ev);
  const up = () => { R.drag = false; R.hold = performance.now() + 1500; removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); }; addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
});

function loop(me) {
  const v = $('video'), c = $('skel'), g = c.getContext('2d'); let lastFrame = -1;
  const tick = () => {
    if (cam !== me) return;
    requestAnimationFrame(tick);
    const now = performance.now();
    if (me.phase === 'rest') { if (me.replay) replayStep(me, now, c, g); return; } // resting: no tracking, which also saves battery
    if (v.readyState < 2 || !v.videoWidth || v.currentTime === lastFrame) return;
    lastFrame = v.currentTime;
    if (c.width !== v.videoWidth || c.height !== v.videoHeight) { c.width = v.videoWidth; c.height = v.videoHeight; }
    let r; try { r = me.pose.detect(v, now); } catch (err) { if ((me.errs = (me.errs || 0) + 1) > 60) { msg('Tracking stopped. Close and start the set again.'); } return; }
    me.errs = 0; draw(g, c, r.n, me.flash > now, me.coach?.live?.phase || 'rest', me.coach);
    if (me.phase === 'live' && me.coach) { if (me.coach.phase === 'go' && !me.coach.t.hold) capture(me, v, r.n, now); onEvents(me.coach.feed(r.n, r.W, c.width, c.height, now), now); if (cam === me && me.phase === 'live') liveView(me, now); }
  };
  tick();
}
const BONES = [[11, 13], [13, 15], [12, 14], [14, 16], [11, 12], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32], [27, 29], [28, 30]];
const HOT = { knee: [25, 26], elbow: [13, 14], hip: [23, 24], shoulder: [11, 12], hands: [15, 16] };
function draw(g, c, n, bad, ph = 'rest', coach = null, keep = false) {
  if (!keep) g.clearRect(0, 0, c.width, c.height); if (!n) return;
  const u = Math.max(c.width, c.height) / 640, X = (q) => q.x * c.width, Y = (q) => q.y * c.height, hot = coach ? HOT[coach.t.sig] : [], tint = bad ? '#ff3b30' : '#ffffff';
  g.lineCap = 'round'; g.lineWidth = 3 * u; g.strokeStyle = tint;
  for (const [a, b] of BONES) { if (Math.min(n[a].visibility, n[b].visibility) < 0.4) continue; g.beginPath(); g.moveTo(X(n[a]), Y(n[a])); g.lineTo(X(n[b]), Y(n[b])); g.stroke(); }
  n.forEach((q, i) => { if (q.visibility < 0.4) return; const on = hot.includes(i); g.beginPath(); g.arc(X(q), Y(q), (on ? 9 : i < 11 ? 2.5 : 4.5) * u, 0, 7); g.fillStyle = on ? (bad ? '#ff3b30' : PHASE[ph].c) : tint; g.fill(); if (on) { g.lineWidth = 2.5 * u; g.strokeStyle = '#fff'; g.stroke(); g.lineWidth = 3 * u; g.strokeStyle = tint; } });
}
function onEvents(evs, now) {
  const me = cam;
  for (const ev of evs) {
    if (ev.type === 'ready') { ding('go'); talk('Go.'); }
    if (ev.type === 'rep') { $('camReps').textContent = ev.n; ding('rep'); if (P().count && !evs.some((x) => x.type === 'cue')) talk(String(ev.n)); }
    if (ev.type === 'second') $('camReps').textContent = ev.n;
    if (ev.type === 'cue') { const fix = !['good', 'two', 'target', 'ten', 'switch'].includes(ev.key); cueText(ev.text, fix); talk(ev.text); if (fix) { ding('bad'); me.flash = now + 1200; me.fix = { key: ev.key, text: ev.text }; fixBox(); askVoice(me); } }
    if (ev.type === 'hint') talk("If that's as far as you can go, hold the next one still for two seconds.", { queue: true });
    if (ev.type === 'fixed') {
      saveFit(me.e, me.coach.fit); $('camReps').textContent = me.coach.reps; ding('go'); const t = ev.key !== 'short' ? "OK. I won't say that here again." : ev.added ? `Got it. ${ev.added === 1 ? 'That one counts' : `Those ${ev.added} count`}. ${ev.blurry ? 'I can barely see this move from here, so turn a little.' : "That's your full range now."}` : "Got it. That's your full range now.";
      me.fix = null; me.done = { text: t, before: me.done?.before || ev.before }; fixBox(); cueText('Got it'); talk(t);
    }
    if (ev.type === 'end') return setDone(ev);
  }
  const s = me.coach.status; msg(s || '');
  if (s && now - (me.saidStatus || 0) > 8000 && (me.statusSince ??= now) < now - 2500) { me.saidStatus = now; talk(s); }
  if (!s) me.statusSince = null;
}
const endSet = () => { if (cam?.coach && cam.phase === 'live') { const [ev] = cam.coach.stop(); if (ev) setDone(ev); } };

async function setDone(r) {
  const me = cam, { e, item: it, mode } = me; me.phase = 'rest'; stopListening(); msg(''); cueText('');
  const n = reps2(e) === 2 && e.load !== 'time' ? Math.round(r.reps / 2) : r.reps, tip = tipFor(e.cam, r.faults, r.reps);
  me.tip = tip; me.travel = r.travel; me.probs = problems(e.cam, r.faults).slice(0, 4); me.saw = r.saw;
  // Lowering should take about two seconds; that is where a lot of the muscle work is.
  const low = r.tempo?.length ? avgTempo(r.tempo)[2] : 9; me.slow = low < 1.2 ? `Lowering took ${low.toFixed(1)} seconds. Aim for two.` : '';
  if (r.reps || r.shorts) startReplay(me);
  if (!r.reps) { me.nothing = true; me.last = null; talk(r.shorts ? `None of those counted. ${TRACKERS[e.cam].short}` : "I didn't count any reps."); } else {
    me.nothing = false; ding('done');
    it.log.push({ w: it.w, r: n, cam: 1, clean: reps2(e) === 2 ? Math.round(r.clean / 2) : r.clean, faults: r.faults, ...(r.travel ? { travel: r.travel } : {}), ...(r.tempo?.length ? { tempo: r.tempo } : {}) });
    if (mode === 'workout') { db.active.change = judge(db.active, P(), Date.now(), db.sessions); commit(); } const ch = mode === 'workout' && db.active.change;
    talk(`${e.load === 'time' ? `${n} seconds` : `${r.reps} reps`}. ${me.probs.length ? 'To fix: ' + me.probs.slice(0, ch ? 1 : 2).map((x) => x.text).join(' ') : me.slow ? me.slow : ch ? '' : "I didn't see a form problem."} ${ch ? LOWER(ch.say) : ''}`);
  }
  if (mode === 'practice') { panel(); return; }
  if (me.nothing) { panel(); return; }
  if (it.log.length >= it.sets) return exerciseDone();
  panel();
  if (!await wait(it.pause || it.rest, (k) => { if ($('left')) $('left').textContent = mmss(k); if (k === 10) talk(`Ten seconds. Set ${cam.item.log.length + 1} next.`); if (k <= 3) ding('tick'); }) || me.phase !== 'rest') return;
  countdown();
}
function panel() {
  const { e, item: it, mode, travel, nothing, probs = [], saw, slow, coach: c } = cam, s = it.log[it.log.length - 1], unit = e.load === 'time' ? 'seconds' : 'reps' + (reps2(e) === 2 ? ' each side' : '');
  const fixes = probs.length || slow ? `<div class="fixes"><h3>Fix next set</h3><ul>${probs.map((x) => `<li>${esc(x.text)}<button class="quiet" data-act="cam-notfix" data-k="${x.k}">That's wrong</button></li>`).join('')}${slow ? `<li>${esc(slow)}</li>` : ''}</ul></div>` : '';
  const g = cam.replay ? `${graphBox(c)}` : '', last = cam.finishing, rest = mode !== 'practice' && !nothing;
  const go = nothing ? btn('cam-again', 'Try this set again', 'main') : mode === 'practice' ? btn('cam-again', 'Do another set', 'main') : cam.over ? btn('cam-close', 'See my workout', 'main') : `${btn('cam-now', last ? 'Next exercise' : 'Skip rest', 'main')}${btn('cam-more', '+30s')}`;
  const top = cam.over || !rest ? '' : `<div class="restbar"><b id="left"></b><span>${last ? 'until the next exercise' : 'rest'}</span></div>`;
  $('camPanel').innerHTML = `${top}${rest ? coachBox(db.active?.change, it, !last) : ''}${nothing ? `<h3>No reps counted</h3>${fixes || `<p>${esc(TRACKERS[e.cam].view)} Good light helps.</p>`}` : fixes || (e.load === 'time' ? '' : '<p class="good">I didn\'t see a form problem.</p>')}${g}
    ${nothing || (mode !== 'practice' && !last) ? '' : didBox(e, it, it.log.length - 1)}
    <p class="muted">${saw ? `Measured: ${esc(saw)}${travel ? `, moving about ${Math.round(travel)} inches` : ''}. ` : ''}I can't judge ${esc(TRACKERS[e.cam].blind)}.</p><div class="row foot">${go}</div>`;
  if (cam.replay) { $('reprows').innerHTML = repRows(c, cam.replay.times, true, cam.replay.k); }
}
async function exerciseDone() {
  const me = cam, a = db.active, next = a.items[a.cur + 1];
  me.finishing = true; panel();
  if (!next) { talk('That was the last exercise.', { queue: true }); me.over = true; panel(); setTimeout(() => { if (cam === me) closeCam(); }, 60000); return; }
  const f = BY_ID[next.ex]; msg(`Next: ${f.name}`);
  talk(`Next: ${f.name}${loadText(f, next.w) && f.load !== 'bw' ? ', ' + loadText(f, next.w).replace(' lb', ' pounds') : ''}.`, { queue: true });
  if (!await wait(Math.max(45, me.item.rest), (k) => { if ($('left')) $('left').textContent = mmss(k); if (k === 10) talk('Ten seconds.'); if (k <= 3) ding('tick'); }) || !db.active) return;
  const cur = item(); me.finishing = false; if (cur.log.length < cur.sets) { me.item = cur; return countdown(); }  // he took "enough" back
  const nx = a.items[a.cur + 1]; if (!nx) return closeCam(); const n = BY_ID[nx.ex]; a.cur++; commit();
  if (!n.cam) { closeCam(); talk(`${n.name}. I can't count this one, so log it by hand.`); return; }
  me.item = nx; me.e = n; me.tip = ''; me.over = false; render(); countdown();
}

// Runs the real tracker on a library photo, so a problem shows up without the camera.
async function selftest() {
  const out = $('testout'); out.textContent = 'Loading…';
  try {
    const t0 = performance.now(), pose = await loadPose((p) => { out.textContent = `Loading… ${Math.round(p * 100)}%`; });
    const im = new Image(); im.src = 'img/test.webp'; await im.decode();
    const c = document.createElement('canvas'); c.width = 360; c.height = 240; const g = c.getContext('2d', { willReadFrequently: true }), knee = [];
    const t1 = performance.now(); let n = 0;
    for (const f of [0, 1]) { g.drawImage(im, f * 360, 0, 360, 240, 0, 0, 360, 240); let r; for (let i = 0; i < 15; i++) { r = pose.detect(c, performance.now()); n++; } if (!r.n) throw new Error('No person found in the test photo'); const k = new Coach('squat'); k.feed(r.n, r.W, 360, 240, 0); knee.push(Math.round(k.sig)); }
    const ms = (performance.now() - t1) / n, ok = knee[0] > 145 && knee[1] < 110;
    out.textContent = `${ok ? 'Working' : 'Not right'}. Standing knee ${knee[0]}°, squat knee ${knee[1]}°. ${Math.round(1000 / ms)} pictures a second on the ${pose.on}. Ready in ${((t1 - t0) / 1000).toFixed(1)}s.`;
  } catch (e) { out.textContent = `Not working: ${e.message || e}`; out.className = 'err'; }
}

addEventListener('pwa', () => { if (db.view === 'today' && !cam) render(); }); if (window.pwa) window.pwa.busy = () => !!cam || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '');
// Opening the app always lands on today's workout, or back in the one he is doing.
db.view = db.active ? 'workout' : 'today';
render();
