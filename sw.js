/* PathwaySolution service worker (V4.14): makes the page installable and opens it at once.
   App shell (the page, manifest, icons): cache-first. The cached copy is shown straight away; a fresh copy is
   fetched in the background for the next visit, and the open page is told when a new version is ready.
   Everything else (the Apps Script data server, other sites, other files) is not touched. */
const CACHE = 'ps-shell-v2';
const SHELL = ['./', 'manifest.webmanifest', 'favicon.ico', 'icons/icon-32.png', 'icons/icon-180.png',
  'icons/icon-192.png?v=3', 'icons/icon-512.png?v=3', 'icons/icon-maskable-512.png?v=3'];
const PAGE = './';
self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => Promise.all(SHELL.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {})))).then(() => self.skipWaiting())
));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
const scopePath = () => new URL(self.registration.scope).pathname;
function isShell(url) {
  if (url.origin !== self.location.origin) return false;
  const rel = url.pathname.slice(scopePath().length);
  if (rel === '' || rel === 'index.html') return 'page';
  return SHELL.includes(rel + url.search) ? 'asset' : false;
}
async function refreshPage(hadCache) {
  try {
    const res = await fetch(new Request(PAGE, { cache: 'no-cache' }));
    if (!res.ok) return;
    const c = await caches.open(CACHE);
    const fresh = await res.clone().text();
    const prev = hadCache ? await caches.match(PAGE) : null, old = prev ? await prev.text() : null;   // read again: the first copy went to the page
    await c.put(PAGE, res);
    if (old != null && old !== fresh) {
      // the page that is opening may not be listening yet: tell it now and once more a moment later
      const tell = async () => (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).forEach(cl => cl.postMessage({ type: 'ps-update' }));
      await tell(); await new Promise(r => setTimeout(r, 2500)); await tell();
    }
  } catch (e) { /* offline: keep the cached page */ }
}
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const url = new URL(r.url), kind = isShell(url);
  if (!kind) return;
  if (kind === 'page') {
    const cached = caches.match(PAGE), upd = cached.then(m => refreshPage(!!m));
    e.waitUntil(upd);
    e.respondWith(cached.then(m => m || upd.then(() => caches.match(PAGE)).then(x => x || fetch(r))));
    return;
  }
  e.respondWith(caches.match(r).then(m => m || fetch(r).then(res => { if (res.ok) { const c = res.clone(); caches.open(CACHE).then(x => x.put(r, c)); } return res; })));
});
