import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import manifest from '../app/manifest.ts';
import config from '../next.config.ts';
import {
  appendMaskedHistory,
  isIosSafari,
  isPwaDismissed,
  isStandaloneDisplay,
  loadMaskedHistory,
  maskDisplayForStorage,
  normalizeAccountDigits,
  normalizeIndonesianPhone,
  parseCheckUrlParams,
  PWA_COOLDOWN_MS,
  PWA_DISMISS_KEY,
} from '../lib/pwa-install.ts';

const assets = [
  '/offline',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/icons/icon-maskable-512x512.png',
  '/icons/apple-touch-icon.png',
];
const worker = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
const origin = 'https://selidiki.test';

test('manifest has standalone display, start_url, >=3 shortcuts, share_target, and valid opaque PNG icons', async () => {
  const app = manifest();
  assert.deepEqual(
    [app.id, app.short_name, app.start_url, app.scope, app.display, app.orientation],
    ['/', 'SELIDIKI', '/check?source=pwa', '/', 'standalone', 'portrait']
  );
  assert(Array.isArray(app.shortcuts) && app.shortcuts.length >= 3);
  assert.deepEqual(
    app.shortcuts.map((item) => item.url),
    [
      '/check?mode=rekening&source=shortcut',
      '/check?mode=phone&source=shortcut',
      '/lapor?source=shortcut',
    ]
  );
  assert.deepEqual(app.share_target, {
    action: '/check',
    method: 'GET',
    enctype: 'application/x-www-form-urlencoded',
    params: { title: 'title', text: 'text', url: 'url' },
  });
  assert.equal(app.icons.length, 4);
  for (const [path, size] of [
    ...app.icons.map((icon) => [icon.src, Number(icon.sizes.split('x')[0])]),
    ['/icons/apple-touch-icon.png', 180],
  ]) {
    const png = await readFile(new URL(`../public${path}`, import.meta.url));
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.toString('ascii', 12, 16), 'IHDR');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [size, size]);
    assert.equal(png[25], 2, 'opaque RGB');
    assert.equal(png.includes(Buffer.from('tRNS')), false);
  }
});

test('static offline mapping and service-worker cache headers remain strict', async () => {
  assert.deepEqual(await config.rewrites(), [{ source: '/offline', destination: '/offline.html' }]);
  const headers = await config.headers();
  const swRule = headers.find((item) => item.source === '/sw.js');
  assert(
    swRule.headers.some(
      (header) => header.key === 'Cache-Control' && header.value === 'no-cache, no-store, must-revalidate'
    )
  );
  assert(
    swRule.headers.some(
      (header) => header.key === 'Service-Worker-Allowed' && header.value === '/'
    )
  );
  const offline = await readFile(new URL('../public/offline.html', import.meta.url), 'utf8');
  assert.match(offline, /name="robots" content="noindex, nofollow"/);
  assert.match(offline, /window\.location\.reload\(\)/);
  assert.doesNotMatch(offline, /\b(?:fetch\(|src=)/);
});

test('install prompt dismissal cooldown is 7 days; iOS & standalone detection work cleanly', () => {
  const now = 1_800_000_000_000;
  assert.equal(PWA_DISMISS_KEY, 'selidiki_pwa_dismissed_at');
  assert.equal(PWA_COOLDOWN_MS, 7 * 86_400_000);
  for (const value of [null, 'bad', '0', String(now + 1), String(now - PWA_COOLDOWN_MS)]) {
    assert.equal(isPwaDismissed(value, now), false);
  }
  for (const value of [String(now), String(now - PWA_COOLDOWN_MS + 1)]) {
    assert.equal(isPwaDismissed(value, now), true);
  }
  assert(isIosSafari('iPhone Version/18.0 Mobile Safari/604.1', 'iPhone', 5));
  assert(isIosSafari('Macintosh Version/18.0 Safari/604.1', 'MacIntel', 5));
  assert(!isIosSafari('Macintosh Version/18.0 Safari/604.1', 'MacIntel', 0));
  assert(!isIosSafari('iPhone CriOS/1 Mobile Safari/604.1', 'iPhone', 5));
  assert.equal(isStandaloneDisplay(true, false), true);
  assert.equal(isStandaloneDisplay(false, true), true);
  assert.equal(isStandaloneDisplay(false, false), false);
});

test('share_target parameter parsing, norek/phone normalization, and masked-only local history', () => {
  // 1. Web Share Target from WhatsApp with XSS angle brackets & URL
  const sharedLink = parseCheckUrlParams({
    title: '<script>alert(1)</script> Promo',
    text: 'Cek link ini',
    url: 'https://dana-kaget-klaim.xyz/claim',
  });
  assert.equal(sharedLink.fromShareTarget, true);
  assert.equal(sharedLink.autoRunSafe, false);
  assert(!sharedLink.combinedQuery.includes('<script>'));
  assert(sharedLink.combinedQuery.includes('https://dana-kaget-klaim.xyz/claim'));

  // 2. Direct shortcut mode & bank/account detection
  const rekShortcut = parseCheckUrlParams({ mode: 'rekening' });
  assert.equal(rekShortcut.mode, 'rekening');
  const bankQuery = parseCheckUrlParams({ q: 'BCA 1234-5678-90' });
  assert.equal(bankQuery.mode, 'rekening');
  assert.equal(bankQuery.bankCode, 'BCA');
  assert.equal(bankQuery.accountNumber, '1234567890');

  // 3. Phone normalization & account digit cleanup
  assert.equal(normalizeAccountDigits(' 1234-5678 90.12 '), '123456789012');
  const phoneOk = normalizeIndonesianPhone('+62 812-3456-7890');
  assert.equal(phoneOk.valid, true);
  assert.equal(phoneOk.canonical, '+6281234567890');
  assert.equal(normalizeIndonesianPhone('08123').valid, false);
  assert.equal(normalizeIndonesianPhone('+14155551234').valid, false);

  // 4. Masked-only local history never keeps raw PII or chat messages
  assert.equal(
    maskDisplayForStorage({ detectedType: 'BANK_ACCOUNT', maskedDisplay: 'BCA ****4821', bankCode: 'BCA' }),
    'BCA ••••4821'
  );
  assert.equal(
    maskDisplayForStorage({ detectedType: 'PHONE', maskedDisplay: '+62812****890' }),
    '0812••••890'
  );
  assert.equal(
    maskDisplayForStorage({ detectedType: 'MESSAGE', maskedDisplay: 'Jangan bagikan OTP.' }),
    null
  );

  let hist = [];
  for (let i = 0; i < 7; i++) {
    hist = appendMaskedHistory(hist, {
      mode: 'rekening',
      maskedDisplay: `BCA ••••000${i}`,
      bankCode: 'BCA',
      riskLabel: 'BELUM_ADA_LAPORAN',
      riskScore: 0,
    });
  }
  assert.equal(hist.length, 5);
  assert.equal(loadMaskedHistory(JSON.stringify(hist)).length, 5);
  assert.deepEqual(loadMaskedHistory('not-json'), []);
});

function harness(fetcher) {
  const listeners = new Map();
  const writes = new Map();
  const deleted = [];
  const calls = [];
  const backgroundWork = [];
  let fallbackReads = 0;
  runInNewContext(worker, {
    URL,
    Response,
    fetch: (input, options) => {
      calls.push([input, options]);
      return fetcher(input, options);
    },
    self: {
      location: { origin },
      addEventListener: (name, fn) => listeners.set(name, fn),
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
    },
    caches: {
      keys: async () => ['unrelated', 'selidiki-offline-v1', 'selidiki-pwa-v1', 'selidiki-pwa-v2'],
      delete: async (key) => deleted.push(key),
      open: async (key) => {
        assert.equal(key, 'selidiki-pwa-v2');
        return {
          put: async (path, response) => writes.set(path, response),
          match: async (path) => {
            fallbackReads++;
            return writes.get(path);
          },
        };
      },
    },
  });
  return {
    writes,
    calls,
    deleted,
    backgroundWork,
    get fallbackReads() {
      return fallbackReads;
    },
    lifecycle(name) {
      let work;
      listeners.get(name)({
        waitUntil: (value) => {
          work = value;
        },
      });
      return work;
    },
    dispatch(path, method = 'GET', mode = 'navigate') {
      let result;
      listeners.get('fetch')({
        request: { url: new URL(path, origin).href, method, mode },
        respondWith: (response) => {
          result = response;
        },
        waitUntil: (p) => {
          backgroundWork.push(p);
        },
      });
      return result;
    },
  };
}

function staticResponse(url, changes = {}) {
  const pathname = new URL(url).pathname;
  const contentType = pathname.endsWith('/offline')
    ? 'text/html; charset=utf-8'
    : pathname.startsWith('/api/')
      ? 'application/json; charset=utf-8'
      : 'image/png';
  const base = {
    status: 200,
    url,
    redirected: false,
    headers: new Headers({ 'Content-Type': contentType }),
    clone() {
      return { ...base, ...changes };
    },
    ...changes,
  };
  return base;
}

test('install precaches credential-free assets and activate removes old selidiki-pwa-v1 cache', async () => {
  const sw = harness(async (url) => staticResponse(url));
  await sw.lifecycle('install');
  assert.deepEqual([...sw.writes.keys()], assets);
  for (const [, options] of sw.calls) {
    assert.deepEqual({ ...options }, { cache: 'no-store', credentials: 'omit', redirect: 'error' });
  }
  await sw.lifecycle('activate');
  assert.deepEqual(sw.deleted, ['selidiki-offline-v1', 'selidiki-pwa-v1']);
});

test('install rejects redirects, wrong MIME, wrong URL and failed responses without writes', async () => {
  for (const bad of [
    { redirected: true },
    { url: `${origin}/login` },
    { status: 503 },
    { headers: new Headers({ 'content-type': 'application/json' }) },
  ]) {
    const sw = harness(async (url) => staticResponse(url, url.endsWith('/offline') ? bad : {}));
    await assert.rejects(sw.lifecycle('install'), /Invalid PWA precache response/);
    assert.equal(sw.writes.size, 0);
  }
});

test('SW excludes sensitive routes and non-GET requests; applies SWR only to allowlisted public bank/pindar/icon assets', async () => {
  const sw = harness(async (input) => {
    const href = typeof input === 'string' ? input : input.url;
    if (href.endsWith('/unreachable')) throw new TypeError('network unavailable');
    if (href.includes('/api/v1/public/banks') || href.includes('/api/v1/public/verified-entities')) {
      return staticResponse(href);
    }
    if (typeof input === 'string') return staticResponse(input);
    return new Response('from network', { status: href.endsWith('/server-error') ? 503 : 200 });
  });
  await sw.lifecycle('install');

  // Sensitive routes & mutations are strictly bypassed (never intercepted or cached)
  for (const path of [
    '/admin',
    '/admin/blog',
    '/api/admin/reports',
    '/api/admin/metrics',
    '/api/v1/auth/me',
    '/auth/session',
    '/login',
    '/signup',
    '/account',
    '/_next/data/x',
    '/lapor',
    '/sanggah',
    '/verify',
    '/hapus-akun',
    '/%61dmin',
    'https://other.test/',
  ]) {
    assert.equal(sw.dispatch(path, 'GET', 'navigate'), undefined, `navigate bypass ${path}`);
    assert.equal(sw.dispatch(path, 'GET', 'cors'), undefined, `fetch bypass ${path}`);
  }
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    assert.equal(sw.dispatch('/api/v1/public/banks', method, 'cors'), undefined, method);
    assert.equal(sw.dispatch('/', method, 'navigate'), undefined, method);
  }
  // Non-allowlisted query on verified-entities is NOT cached
  assert.equal(
    sw.dispatch('/api/v1/public/verified-entities?category=ewallet_bi', 'GET', 'cors'),
    undefined
  );

  // Allowlisted SWR endpoints populate cache & serve stale-while-revalidate
  const banksFirst = await sw.dispatch('/api/v1/public/banks', 'GET', 'cors');
  assert.equal(banksFirst.status, 200);
  assert(sw.writes.has('/api/v1/public/banks'));

  const pindarFirst = await sw.dispatch('/api/v1/public/verified-entities?category=pindar_ojk', 'GET', 'cors');
  assert.equal(pindarFirst.status, 200);
  assert(sw.writes.has('/api/v1/public/verified-entities?category=pindar_ojk'));

  // Second request returns cached immediately and queues background revalidation
  const firstCachedBanks = sw.writes.get('/api/v1/public/banks');
  const banksSecond = await sw.dispatch('/api/v1/public/banks', 'GET', 'cors');
  assert.equal(banksSecond, firstCachedBanks);
  await Promise.all(sw.backgroundWork);

  // Navigation requests (including /check?source=pwa) are network-only and fall back to /offline on failure
  assert.equal((await sw.dispatch('/check?source=pwa', 'GET', 'navigate')).status, 200);
  assert.equal((await sw.dispatch('/server-error', 'GET', 'navigate')).status, 503);
  assert.equal(await sw.dispatch('/unreachable', 'GET', 'navigate'), sw.writes.get('/offline'));
  assert(!sw.writes.has('/check?source=pwa'));
});
