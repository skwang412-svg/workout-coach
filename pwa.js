// Installed-app parts: the icon on the home screen, and coming back to the app on the newest version.
const mine = document.querySelector('meta[name=version]')?.content, pwa = window.pwa = { installed: matchMedia('(display-mode: standalone)').matches, ask: null };
const tell = () => dispatchEvent(new Event('pwa'));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => { pwa.reg = r; }).catch(() => {});
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); pwa.ask = async () => { pwa.ask = null; e.prompt(); await e.userChoice; tell(); }; tell(); });
addEventListener('appinstalled', () => { pwa.installed = true; pwa.ask = null; tell(); });
if (pwa.installed) navigator.storage?.persist?.().catch(() => {}); // asks Chrome not to clear his history when space runs low
// Android often brings the app back without reloading it, so look for a new version each time it comes back into view.
let looking = false;
async function look() {
  if (looking || document.visibilityState !== 'visible' || !navigator.onLine) return; looking = true;
  try { const v = (await (await fetch(`files.json?t=${Date.now()}`, { cache: 'no-store' })).json()).version, tried = sessionStorage.getItem('tried'); if (v && v !== mine && tried !== `${v}|${Math.floor(Date.now() / 6e4)}` && !pwa.busy?.()) { sessionStorage.setItem('tried', `${v}|${Math.floor(Date.now() / 6e4)}`); location.reload(); } } catch {} looking = false;
}
document.addEventListener('visibilitychange', look); addEventListener('online', look); addEventListener('load', () => setTimeout(look, 4000));
