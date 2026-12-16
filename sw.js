// Bump SW_VERSION on every deploy — changing these bytes is what tells the
// browser a new service worker exists and forces installed PWAs to update.
const SW_VERSION = '2026-12-16-2';
const CACHE_NAME = 'ahbc-inventory-' + SW_VERSION;

// Precache is a convenience, not a requirement: the fetch handler is network-first
// and caches on demand. A missing or redirecting URL must never break the install.
const ASSETS = [
  './inventory-count.html',
  './instruction-manual.html',
  './deliveries.json',
  // Sign-in needs these. Without them in the new cache, the first offline open
  // after an update could not load the user list and nobody could log in.
  './auth.json',
  './products.json',
  './locations.json',
  './manifest.json',
  './logo.png',
  './tree-mark.png',
  './apple-touch-icon.png?v=3',
  './icon-192.png?v=3',
  './icon-512.png?v=3',
  './icon-512-maskable.png?v=3',
  // Login kit — the sign-in screen is the first thing shown, often offline.
  './assets/favicon.png',
  './assets/tree.png',
  './assets/ghost.png',
  './assets/texture.jpg',
  './assets/fonts/montserrat-600.woff2',
  './assets/fonts/montserrat-700.woff2',
  './assets/fonts/montserrat-800.woff2',
  './assets/fonts/opensans-400.woff2',
  './assets/fonts/opensans-600.woff2',
  './assets/fonts/opensans-700.woff2',
  'https://fonts.googleapis.com/css2?family=Montserrat:wght@500;600;700;800;900&family=Open+Sans:ital,wght@0,400;0,500;0,600;0,700;1,400&display=swap',
  'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.3.0/exceljs.min.js',
  'https://unpkg.com/@zxing/library@0.19.1/umd/index.min.js'
];

// Install: cache each asset independently so one failure can't reject the install
self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      Promise.allSettled(
        // Our own files skip the browser's HTTP cache (cache:'reload'), so a
        // deploy precaches what was just published. The CDN libraries are
        // pinned to a version and never change, so they come from the HTTP
        // cache when they can instead of re-downloading ~1.5 MB per deploy.
        ASSETS.map(url => cache.add(url.startsWith('http') ? url : new Request(url, { cache: 'reload' })).catch(() => null))
      )
    )
  );
});

// Activate: delete every cache EXCEPT the one install just built.
// Filtering on CACHE_NAME is load-bearing — without it the fresh precache is
// deleted milliseconds after it is written, and only files the page happens to
// request end up cached (the instruction manual never would).
// Before an old cache goes, anything the new one lacks is carried over. If a
// file failed to precache on a weak signal, the phone keeps its last good copy
// rather than losing it, so an update can never leave someone unable to sign in.
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const fresh = await caches.open(CACHE_NAME);
    for (const key of await caches.keys()) {
      if (key === CACHE_NAME) continue;
      try {
        const old = await caches.open(key);
        for (const req of await old.keys()) {
          if (req.url.includes('?ts=')) continue;      // one-off checks at export
          if (await fresh.match(req)) continue;        // the new copy wins
          const res = await old.match(req);
          if (res) await fresh.put(req, res);
        }
      } catch (e) { /* carrying over is best-effort; never block activation */ }
      await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

// Fetch: network first, fall back to cache if offline or the server errors.
// Only good responses are cached: a 404 or 500 must never overwrite the last
// good copy of a file (the user list above all), or a server hiccup could lock
// phones out the next time they are offline.
self.addEventListener('fetch', event => {
  event.respondWith(
    fetch(event.request)
      .then(response => {
        if (response.ok || response.type === 'opaque') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
          return response;
        }
        return caches.match(event.request).then(cached => cached || response);
      })
      .catch(() => caches.match(event.request))
  );
});
