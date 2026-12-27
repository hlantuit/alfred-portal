/* Opens the last copy of the page when there is no connection. Always asks the network first, so a reload shows the newest.
   Written by scripts/build_pages.py. */
const CACHE = 'alfred-3';
const keyOf = url => { const u = new URL(url); return u.origin === location.origin ? u.origin + u.pathname : url; };
self.addEventListener('install', () => self.skipWaiting());
/* on the first visit the page sends the list of its files, so that a copy is kept from the start */
self.addEventListener('message', e => e.waitUntil(caches.open(CACHE).then(s => Promise.allSettled(e.data.map(async n => { const r = await fetch(n); if (r.ok) await s.put(keyOf(n), r); })))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(l => Promise.all(l.filter(k => k.startsWith('alfred') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), own = u.origin === location.origin, lib = u.host === 'unpkg.com';
  if (e.request.method !== 'GET' || !(own || lib)) return;
  const key = keyOf(e.request.url);
  /* Pages and data: ask the server each time whether there is anything newer. Files with a version never change.
     A new request is made, because browsers do not let the request for a page itself be altered. */
  const ask = own && !u.searchParams.has('v') ? new Request(u.href, { cache: 'no-cache', redirect: e.request.mode === 'navigate' ? 'manual' : 'follow' }) : e.request;
  e.respondWith(fetch(ask).then(r => { if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(CACHE).then(s => s.put(key, c))); } return r; }, () => caches.match(key).then(r => r || Response.error())));
});
