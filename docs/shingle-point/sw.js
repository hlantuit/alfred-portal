/* Opens the last copy of the page when there is no connection. Always asks the network first, so a reload shows the newest.
   Written by scripts/build_pages.py. */
const CACHE = 'alfred-3';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(l => Promise.all(l.filter(k => k.startsWith('alfred') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), own = u.origin === location.origin, lib = u.host === 'unpkg.com';
  if (e.request.method !== 'GET' || !(own || lib)) return;
  const key = own ? u.origin + u.pathname : e.request.url;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(CACHE).then(s => s.put(key, c))); } return r; }, () => caches.match(key).then(r => r || Response.error())));
});
