// Beeps (Web Audio) and spoken cues. Two voices: the phone's own, and Claude's as a backup.
// The phone's voice can fail without any error, so each line is watched: if it hasn't started in time, the backup says it.
let ctx, tts = null, voice = null, dead = 0, keep = null, turn = 0;
export const heard = { by: '', tries: 0 }; // who last actually spoke, for the voice test
export function unlock() { // call from a tap, or the phone keeps the page silent
  try { ctx ??= new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state !== 'running') ctx.resume(); } catch {}
  try { const s = window.speechSynthesis; if (s && !unlock.done) { unlock.done = true; s.resume(); const u = new SpeechSynthesisUtterance('.'); u.volume = 0; s.speak(u); } } catch {}
}
function tone(f, at, len, vol = 0.5, type = 'sine') {
  if (!ctx) return; if (ctx.state !== 'running') ctx.resume();
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
  o.frequency.value = f; o.type = type; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + len);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + len + 0.02);
}
export const beep = { rep: () => tone(988, 0, 0.16, 0.7), bad: () => { tone(196, 0, 0.14, 0.6, 'square'); tone(165, 0.17, 0.2, 0.6, 'square'); }, go: () => { tone(660, 0, 0.12); tone(990, 0.14, 0.2); }, done: () => { tone(784, 0, 0.14); tone(988, 0.15, 0.14); tone(1319, 0.3, 0.3); }, tick: () => tone(660, 0, 0.08, 0.35) };
const pickVoice = () => { try { const v = speechSynthesis.getVoices(), en = v.filter((x) => /^en/i.test(x.lang)); voice = en.find((x) => /^en[-_]US/i.test(x.lang) && x.localService) || en.find((x) => x.localService) || en[0] || null; } catch {} };
if (window.speechSynthesis) { pickVoice(); speechSynthesis.addEventListener?.('voiceschanged', pickVoice); }
window.claude?.use?.('tts').then((t) => { tts = t; }).catch(() => {});

const backup = (text, me) => { if (!tts || me !== turn) return false; tts.speak(text, { rate: 1.2, language: 'en' }).then(() => { heard.by = "Claude's voice"; }, () => {}); return true; };
export function say(text, { queue = false } = {}) {
  const s = window.speechSynthesis, me = queue ? turn : ++turn; heard.tries++;
  if (!s || (dead >= 2 && tts)) { backup(text, me); return; }
  const speak = () => {
    if (!queue && me !== turn) return; // a newer line replaced this one
    let started = false;
    const u = new SpeechSynthesisUtterance(text); keep = u; // held on to, because Chrome drops lines nothing refers to
    if (voice) u.voice = voice; u.lang = 'en-US'; u.rate = 1.1;
    u.onstart = () => { started = true; dead = 0; heard.by = "your phone's voice"; };
    u.onerror = (e) => { if (started || e.error === 'interrupted' || e.error === 'canceled') return; started = true; dead++; backup(text, me); };
    try { s.resume(); s.speak(u); } catch { dead++; backup(text, me); return; }
    if (!queue) setTimeout(() => { if (!started && me === turn) { dead++; try { if (tts) s.cancel(); } catch {} backup(text, me); } }, 1200);
  };
  try { if (!queue && (s.speaking || s.pending)) { s.cancel(); setTimeout(speak, 90); return; } } catch {} // Android drops a line spoken right after cancel()
  speak();
}
export const hush = () => { turn++; try { speechSynthesis.cancel(); } catch {} try { tts?.stop(); } catch {} };
