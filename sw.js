// Keeps the installed app on the newest version. files.json lists every file with a fingerprint of its content.
// On each open, with a connection, it reads that list, fetches only the files that changed, checks them, and switches to the new
// version in one go. With no connection, or if anything is missing, the last complete version opens instead.
const SCOPE = new URL('./', self.location.href).href, STORE = 'workout-coach', LIST = SCOPE + '__list', at = (sha) => SCOPE + '__f/' + sha;
let list = null; // the version now in use
const box = () => caches.open(STORE);
const current = async () => (list ??= await (await box()).match(LIST).then((r) => r?.json()) ?? null);
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('slow')), ms))]);

async function grab(path, f) {
  const c = await box(), have = await c.match(at(f.h)); if (have) return have;
  const r = await fetch(`${SCOPE}${path}?v=${f.h.slice(0, 12)}`, { cache: 'no-store' }); if (!r.ok) throw new Error(`${path} ${r.status}`);
  const body = await r.arrayBuffer(); if (hex(await crypto.subtle.digest('SHA-256', body)) !== f.h) throw new Error(`${path} is not this version yet`);
  const out = new Response(body, { headers: { 'Content-Type': f.t, 'Content-Length': String(body.byteLength) } }); await c.put(at(f.h), out.clone()); return out;
}
// Gets a newer version ready without touching the one in use, so an open page never mixes files of two versions.
let busy = null;
const prepare = () => (busy ??= (async () => {
  const r = await fetch(`${SCOPE}files.json?t=${Date.now()}`, { cache: 'no-store' }); if (!r.ok) throw new Error('no list'); const next = await r.json(); if ((await current())?.version === next.version) return null;
  await Promise.all(Object.entries(next.files).filter(([, f]) => f.core).map(([p, f]) => grab(p, f))); return next; // everything the app needs to start
})().finally(() => { busy = null; }));
async function use(next) {
  if (!next) return; const c = await box(); await c.put(LIST, new Response(JSON.stringify(next))); list = next;
  const keep = new Set([LIST, ...Object.values(next.files).map((f) => at(f.h))]); for (const k of await c.keys()) if (!keep.has(k.url)) await c.delete(k);
}

self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(prepare().then(async (n) => { if (!await current()) await use(n); }).catch(() => {})); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const q = e.request, u = new URL(q.url); if (q.method !== 'GET' || !u.href.startsWith(SCOPE)) return;
  const path = decodeURIComponent(u.pathname.slice(new URL(SCOPE).pathname.length)) || 'index.html';
  if (path === 'files.json' || path === 'sw.js') return;
  e.respondWith((async () => {
    if (q.mode === 'navigate') { try { await use(await within(prepare(), await current() ? 6000 : 20000)); } catch {} try { return await grab('index.html', (await current()).files['index.html']); } catch { return fetch(q); } }
    const now = await current(), f = now?.files[path]; if (!f) return fetch(q);
    try { return await grab(path, f); } catch { return fetch(q); }
  })());
});
