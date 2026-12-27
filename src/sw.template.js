/*
 * Star Raiders service worker (OVERHAUL_PLAN Phase 13: offline play). Built by vite.config.ts,
 * which fills in PRECACHE (game and page shells) and VERSION. The whole game is cached on
 * install; pages come from the network when it is there and from the cache when it is not;
 * the hashed assets always from the cache.
 */
const VERSION = '__VERSION__';
const PRECACHE = __PRECACHE__;
const CACHE = `star-raiders-${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('star-raiders-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/story/')) return;
  if (req.mode === 'navigate') {
    // The installed shells stay paired with their hashed scripts until activation.
    // A visit to /play/ must never overwrite the article (or vice versa).
    url.search = '';
    url.pathname = url.pathname.replace(/\/index\.html$/, '/').replace(/\/play$/, '/play/');
    event.respondWith(fetch(req).catch(async () => {
      const cache = await caches.open(CACHE);
      return (await cache.match(url.href)) || Response.error();
    }));
    return;
  }
  event.respondWith(caches.open(CACHE).then(async cache =>
    (await cache.match(req, { ignoreSearch: true })) || fetch(req)
  ));
});
