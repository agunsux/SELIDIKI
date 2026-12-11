import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import manifest from '../app/manifest.ts';
import config from '../next.config.ts';
import { isIosSafari, isPwaDismissed, PWA_COOLDOWN_MS, PWA_DISMISS_KEY } from '../lib/pwa-install.ts';

const assets = ['/offline', '/icons/icon-192x192.png', '/icons/icon-512x512.png'];
const worker = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
const origin = 'https://selidiki.test';

test('manifest and four PNG IHDRs meet the install contract', async () => {
  const app = manifest();
  assert.deepEqual([app.id, app.name, app.short_name, app.start_url, app.scope, app.display, app.orientation],
    ['/', 'Selidiki', 'Selidiki', '/?source=pwa', '/', 'standalone', 'portrait']);
  assert.deepEqual(app.shortcuts.map(item => item.url), ['/check', '/radar']);
  assert.deepEqual(app.icons.map(icon => [icon.src, icon.purpose, icon.type, icon.sizes]), [
    [assets[1], 'any', 'image/png', '192x192'], [assets[2], 'any', 'image/png', '512x512'],
    ['/icons/icon-maskable-512x512.png', 'maskable', 'image/png', '512x512'],
  ]);
  for (const [path, size] of [...app.icons.map(icon => [icon.src, Number(icon.sizes.split('x')[0])]), ['/icons/apple-touch-icon.png', 180]]) {
    const png = await readFile(new URL(`../public${path}`, import.meta.url));
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.toString('ascii', 12, 16), 'IHDR');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [size, size]);
    assert.equal(png[25], 2, 'opaque RGB');
    assert.equal(png.includes(Buffer.from('tRNS')), false);
  }
});

test('static offline mapping and service-worker cache header', async () => {
  assert.deepEqual(await config.rewrites(), [{ source: '/offline', destination: '/offline.html' }]);
  const headers = await config.headers();
  assert(headers.find(item => item.source === '/sw.js').headers.some(header => header.key === 'Cache-Control' &&
    header.value === 'no-cache, no-store, must-revalidate'));
  const offline = await readFile(new URL('../public/offline.html', import.meta.url), 'utf8');
  assert.match(offline, /name="robots" content="noindex, nofollow"/);
  assert.match(offline, /window\.location\.reload\(\)/);
  assert.doesNotMatch(offline, /\b(?:fetch\(|src=)/);
});

test('dismissal expires at exactly 14 days; invalid storage is ignored', () => {
  const now = 1_800_000_000_000;
  assert.equal(PWA_DISMISS_KEY, 'selidiki_pwa_dismissed_at');
  assert.equal(PWA_COOLDOWN_MS, 14 * 86_400_000);
  for (const value of [null, 'bad', '0', String(now + 1), String(now - PWA_COOLDOWN_MS)]) assert.equal(isPwaDismissed(value, now), false);
  for (const value of [String(now), String(now - PWA_COOLDOWN_MS + 1)]) assert.equal(isPwaDismissed(value, now), true);
  assert(isIosSafari('iPhone Version/18.0 Mobile Safari/604.1', 'iPhone', 5));
  assert(isIosSafari('Macintosh Version/18.0 Safari/604.1', 'MacIntel', 5));
  assert(!isIosSafari('Macintosh Version/18.0 Safari/604.1', 'MacIntel', 0));
  assert(!isIosSafari('iPhone CriOS/1 Mobile Safari/604.1', 'iPhone', 5));
});

function harness(fetcher) {
  const listeners = new Map();
  const writes = new Map();
  const deleted = [];
  const calls = [];
  let fallbackReads = 0;
  runInNewContext(worker, {
    URL, Response,
    fetch: (input, options) => { calls.push([input, options]); return fetcher(input, options); },
    self: { location: { origin }, addEventListener: (name, fn) => listeners.set(name, fn), skipWaiting: async () => {}, clients: { claim: async () => {} } },
    caches: {
      keys: async () => ['unrelated', 'selidiki-offline-v1', 'selidiki-pwa-v0', 'selidiki-pwa-v1'],
      delete: async key => deleted.push(key),
      open: async key => {
        assert.equal(key, 'selidiki-pwa-v1');
        return { put: async (path, response) => writes.set(path, response), match: async path => { fallbackReads++; return writes.get(path); } };
      },
    },
  });
  return {
    writes, calls, deleted, get fallbackReads() { return fallbackReads; },
    lifecycle(name) { let work; listeners.get(name)({ waitUntil: value => { work = value; } }); return work; },
    navigate(path, method = 'GET', mode = 'navigate') {
      let result;
      listeners.get('fetch')({ request: { url: new URL(path, origin).href, method, mode }, respondWith: response => { result = response; } });
      return result;
    },
  };
}

function staticResponse(url, changes = {}) {
  return { status: 200, url, redirected: false, headers: new Headers({ 'Content-Type': url.endsWith('/offline') ? 'text/html; charset=utf-8' : 'image/png' }), ...changes };
}

test('install precaches only credential-free allowlisted responses; removes only old SELIDIKI caches', async () => {
  const sw = harness(async url => staticResponse(url));
  await sw.lifecycle('install');
  assert.deepEqual([...sw.writes.keys()], assets);
  for (const [, options] of sw.calls) assert.deepEqual({ ...options }, { cache: 'no-store', credentials: 'omit', redirect: 'error' });
  await sw.lifecycle('activate');
  assert.deepEqual(sw.deleted, ['selidiki-offline-v1', 'selidiki-pwa-v0']);
});

test('install rejects redirects, wrong MIME, wrong URL and failed responses without writes', async () => {
  for (const bad of [{ redirected: true }, { url: `${origin}/login` }, { status: 503 }, { headers: new Headers({ 'content-type': 'application/json' }) }]) {
    const sw = harness(async url => staticResponse(url, url.endsWith('/offline') ? bad : {}));
    await assert.rejects(sw.lifecycle('install'), /Invalid PWA precache response/);
    assert.equal(sw.writes.size, 0);
  }
});

test('bypass sensitive requests; navigation never caches HTTP responses and falls back only after network failure', async () => {
  const sw = harness(async input => {
    if (typeof input === 'string') return staticResponse(input);
    if (input.url.endsWith('/unreachable')) throw new TypeError('network unavailable');
    return new Response('from network', { status: input.url.endsWith('/server-error') ? 503 : 200 });
  });
  await sw.lifecycle('install');
  for (const path of ['/api', '/api/v1/me', '/auth/session', '/admin', '/admin/blog', '/account', '/login', '/signup', '/_next/data/x', '/check', '/search', '/hasil', '/lapor', '/sanggah', '/verify', '/hapus-akun', '/%61dmin', 'https://other.test/']) {
    assert.equal(sw.navigate(path), undefined, path);
  }
  assert.equal(sw.navigate('/', 'POST'), undefined);
  assert.equal(sw.navigate(assets[1], 'GET', 'no-cors'), undefined);
  assert.equal(sw.calls.length, assets.length);
  assert.equal((await sw.navigate('/?source=pwa')).status, 200);
  assert.equal((await sw.navigate('/server-error')).status, 503);
  assert.equal(sw.fallbackReads, 0);
  assert.equal(await sw.navigate('/unreachable'), sw.writes.get('/offline'));
  assert.equal(sw.fallbackReads, 1);
  assert.deepEqual([...sw.writes.keys()], assets);
});