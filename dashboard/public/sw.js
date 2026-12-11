const CACHE_VERSION = 'selidiki-pwa-v1';
const PRECACHE = ['/offline', '/icons/icon-192x192.png', '/icons/icon-512x512.png'];
const BYPASS = /^\/(?:api|auth|admin|_next\/data|account|login|signup|check|search|hasil|lapor|sanggah|verify|hapus-akun)(?:\/|$)/i;

self.addEventListener('install', event => event.waitUntil((async () => {
  const responses = await Promise.all(PRECACHE.map(async path => {
    const url = new URL(path, self.location.origin).href;
    const response = await fetch(url, { cache: 'no-store', credentials: 'omit', redirect: 'error' });
    const type = path === '/offline' ? 'text/html' : 'image/png';
    if (response.status !== 200 || response.url !== url || response.redirected ||
        response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== type) {
      throw new Error(`Invalid PWA precache response: ${path}`);
    }
    return response;
  }));
  const cache = await caches.open(CACHE_VERSION);
  await Promise.all(PRECACHE.map((path, index) => cache.put(path, responses[index])));
  await self.skipWaiting();
})()));

self.addEventListener('activate', event => event.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(key => key !== CACHE_VERSION &&
    (key.startsWith('selidiki-pwa-') || key.startsWith('selidiki-offline-'))).map(key => caches.delete(key)));
  await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || event.request.mode !== 'navigate') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || url.pathname.includes('%') || BYPASS.test(url.pathname)) return;
  // Successful responses, HTTP errors and redirects go straight to the browser, never to Cache Storage.
  event.respondWith(fetch(event.request, { cache: 'no-store' }).catch(async () => {
    const cache = await caches.open(CACHE_VERSION);
    return (await cache.match('/offline')) || Response.error();
  }));
});