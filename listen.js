// Answering the coach by voice. Off unless he turns it on, because Chrome on Android sends the sound to Google to turn it into words.
// The phone listens for a few seconds, only right after a correction, and only for words that mean "you got that wrong".
const SR = () => window.SpeechRecognition || window.webkitSpeechRecognition;
export const canListen = () => !!SR();
const YES = /\b(wrong|not true|not right|(that|it|this)( one)? count(s|ed)|count (that|it|this)|full rep|as far as|can ?(no|')?t go|all the way|my form('s| is) (fine|good)|i did it)\b/i, OWN = /\b(did ?n.?t|does ?n.?t|did not|does not) count\b/i;
// Does this mean "the coach is wrong"? The coach's own "That one didn't count" must not.
export const meansWrong = (t) => { const s = String(t).replace(/[’`]/g, "'"); return YES.test(s.replace(OWN, '')) ; };
let now = null;
export function stopListening() { const r = now; now = null; if (r) { clearTimeout(r.timer); try { r.rec.abort(); } catch {} } }
// Resolves to { ok, heard, error }. ok: he said the coach is wrong.
export function listen(ms = 6000) {
  stopListening(); const C = SR(); if (!C) return Promise.resolve({ ok: false, heard: '', error: 'none' });
  return new Promise((done) => {
    const rec = new C(), me = { rec }; let heard = '', over = false; now = me; rec.lang = 'en-US'; rec.interimResults = true; rec.maxAlternatives = 4; rec.continuous = false;
    const end = (o) => { if (over) return; over = true; clearTimeout(me.timer); if (now === me) now = null; try { rec.abort(); } catch {} done({ ok: false, heard, error: '', ...o }); };
    rec.onresult = (ev) => { for (const r of ev.results) for (const a of r) { if (!heard || r === ev.results[ev.results.length - 1]) heard = r[0].transcript; if (meansWrong(a.transcript)) return end({ ok: true, heard: a.transcript }); } };
    rec.onerror = (ev) => end({ error: ev.error === 'aborted' || ev.error === 'no-speech' ? '' : ev.error }); rec.onend = () => end({});
    me.timer = setTimeout(() => end({}), ms); try { rec.start(); } catch (e) { end({ error: 'busy' }); }
  });
}
