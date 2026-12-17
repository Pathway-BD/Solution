/* PathwaySolution service worker: makes the page installable as a desktop app.
   Pages always load from the network (so updates arrive at once); the last copy
   of the page is kept only to show something when the laptop is offline.
   Requests to the data server (Apps Script) and other sites are not touched. */
const CACHE = 'ps-shell-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || r.mode !== 'navigate' || new URL(r.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(r).then(res => {
      if (res.ok) { const c = res.clone(); caches.open(CACHE).then(x => x.put('./', c)); }
      return res;
    }).catch(() => caches.match('./').then(m => m || Response.error()))
  );
});
