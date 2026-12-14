const CACHE_VERSION = 'selidiki-pwa-v2';
const PRECACHE = [
  '/offline',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/icons/icon-maskable-512x512.png',
  '/icons/apple-touch-icon.png',
];

// Sensitive & authenticated routes are strictly network-only and never cached.
const SENSITIVE_BYPASS = /^\/(?:admin|api\/admin|auth|login|signup|account|_next\/data)(?:\/|$)/i;
const NAV_BYPASS = /^\/(?:api|auth|admin|_next\/data|account|login|signup|search|hasil|lapor|sanggah|verify|hapus-akun)(?:\/|$)/i;
const PUBLIC_ICON_ASSET = /^\/icons\/[a-z0-9._-]+\.png$/i;

function expectedContentType(pathname) {
  if (pathname === '/offline') return 'text/html';
  if (pathname === '/icon.svg') return 'image/svg+xml';
  if (pathname.endsWith('.png')) return 'image/png';
  if (pathname.startsWith('/api/')) return 'application/json';
  return '';
}

function isSwrPublicAllowlisted(url) {
  if (url.origin !== self.location.origin) return false;
  if (url.pathname.includes('%') || SENSITIVE_BYPASS.test(url.pathname)) return false;

  if (url.pathname === '/api/v1/public/banks' && !url.search) return true;
  if (url.pathname === '/api/selidiki/public/banks' && !url.search) return true;
  if (url.pathname === '/api/v1/public/verified-entities' && url.search === '?category=pindar_ojk') return true;
  if ((PUBLIC_ICON_ASSET.test(url.pathname) || url.pathname === '/icon.svg') && !url.search) return true;

  return false;
}

function isValidCacheResponse(response, expectedUrl, pathname) {
  if (!response || response.status !== 200 || response.redirected) return false;
  if (expectedUrl && response.url && response.url !== expectedUrl) return false;
  const want = expectedContentType(pathname);
  const actual = response.headers?.get('content-type')?.split(';')[0].trim().toLowerCase() || '';
  return !want || actual === want;
}

self.addEventListener('install', (event) =>
  event.waitUntil(
    (async () => {
      const responses = await Promise.all(
        PRECACHE.map(async (path) => {
          const url = new URL(path, self.location.origin).href;
          const response = await fetch(url, { cache: 'no-store', credentials: 'omit', redirect: 'error' });
          if (!isValidCacheResponse(response, url, path)) {
            throw new Error(`Invalid PWA precache response: ${path}`);
          }
          return response;
        })
      );
      const cache = await caches.open(CACHE_VERSION);
      await Promise.all(PRECACHE.map((path, index) => cache.put(path, responses[index])));
      await self.skipWaiting();
    })()
  )
);

self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(
            (key) =>
              key !== CACHE_VERSION &&
              (key.startsWith('selidiki-pwa-') || key.startsWith('selidiki-offline-'))
          )
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  )
);

self.addEventListener('fetch', (event) => {
  // Never intercept or cache mutations (POST/PUT/DELETE/PATCH).
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || url.pathname.includes('%')) return;
  if (SENSITIVE_BYPASS.test(url.pathname)) return;

  // 1. Stale-while-revalidate ONLY for explicitly allowlisted lightweight public read-only endpoints & icons.
  if (event.request.mode !== 'navigate' && isSwrPublicAllowlisted(url)) {
    const cacheKey = `${url.pathname}${url.search}`;
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_VERSION);
        const cached = await cache.match(cacheKey);
        const revalidate = fetch(url.href, { credentials: 'omit', redirect: 'error' })
          .then(async (networkResponse) => {
            if (isValidCacheResponse(networkResponse, url.href, url.pathname)) {
              const copy = typeof networkResponse.clone === 'function' ? networkResponse.clone() : networkResponse;
              await cache.put(cacheKey, copy);
            }
            return networkResponse;
          })
          .catch(() => null);

        if (cached) {
          if (typeof event.waitUntil === 'function') event.waitUntil(revalidate);
          return cached;
        }
        return (await revalidate) || Response.error();
      })()
    );
    return;
  }

  // 2. Navigation requests: strictly network-only (never cache page HTML), fallback to /offline only on network failure.
  if (event.request.mode !== 'navigate') return;
  if (NAV_BYPASS.test(url.pathname)) return;

  event.respondWith(
    fetch(event.request, { cache: 'no-store' }).catch(async () => {
      const cache = await caches.open(CACHE_VERSION);
      return (await cache.match('/offline')) || Response.error();
    })
  );
});
