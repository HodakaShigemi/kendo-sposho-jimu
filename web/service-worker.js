/* Generated into dist after the build. Only the enumerated public shell is cached. */
const CACHE = __CACHE_NAME__;
const STATIC = __STATIC_URLS__;
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(STATIC)));
  // Wait for every existing client to close. Never force an editing tab to update.
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('kamiken-static-') && key !== CACHE).map(key => caches.delete(key)))));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.search || request.headers.has('Authorization')) return;
  const shell = request.mode === 'navigate' && ['/', '/index.html'].includes(url.pathname);
  if (!shell && !STATIC.includes(url.pathname)) return;
  event.respondWith(caches.open(CACHE).then(async cache => {
    const cached = await cache.match(shell ? '/index.html' : url.pathname);
    return cached || fetch(request, {cache: 'no-store'});
  }));
});
