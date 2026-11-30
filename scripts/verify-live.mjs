import { parseArgs } from 'node:util';
import mintAdminToken from '../backend/scripts/mintAdminToken.js';

const usage = 'Usage: set BASE_URL, PWA_ORIGIN (or APP_BASE_URL), and JWT_SECRET in the environment; run node scripts/verify-live.mjs';
const adminPath = '/api/v1/admin/reports?limit=1';

function parseOrigin(name, value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid origin`);
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) {
    throw new Error(`${name} must use HTTPS (HTTP is allowed only for local smoke tests)`);
  }
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error(`${name} must be an origin without credentials, a path, query, or fragment`);
  }
  return url.origin;
}

async function request(base, path, method, headers, check) {
  let response;
  try {
    response = await fetch(new URL(path, base), {
      method, headers, redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new Error(`${method} ${path}: network error or timeout`);
  }
  try {
    await check(response);
  } finally {
    if (!response.bodyUsed) await response.body?.cancel().catch(() => {});
  }
  console.log(`PASS ${method} ${path} → HTTP ${response.status}`);
}

async function readJson(response, label) {
  try {
    return await response.json();
  } catch {
    throw new Error(`${label}: expected a JSON response`);
  }
}

function expectStatus(response, statuses, label) {
  if (!statuses.includes(response.status)) {
    throw new Error(`${label}: expected HTTP ${statuses.join('/')}, got ${response.status}`);
  }
}

function expectCorsOrigin(response, origin, label) {
  if (response.headers.get('access-control-allow-origin') !== origin) {
    throw new Error(`${label}: Access-Control-Allow-Origin does not match the configured PWA origin`);
  }
}

function headerAllows(response, header, expected) {
  return response.headers.get(header)?.split(',').some(value => value.trim().toLowerCase() === expected);
}

async function main() {
  const { values } = parseArgs({ options: { help: { type: 'boolean' } } });
  if (values.help) return console.log(usage);
  const base = parseOrigin('BASE_URL', process.env.BASE_URL);
  const origin = parseOrigin('PWA_ORIGIN', process.env.PWA_ORIGIN || process.env.APP_BASE_URL || process.env.SELIDIKI_SITE_URL);
  if (!process.env.JWT_SECRET?.trim()) throw new Error('JWT_SECRET must be set in the environment');

  await request(base, '/health', 'GET', {}, async response => {
    expectStatus(response, [200], 'Health');
    if ((await readJson(response, 'Health'))?.db !== 'wal_ok') throw new Error('Health: expected db=wal_ok');
  });

  await request(base, adminPath, 'GET', { Origin: origin }, response => {
    expectStatus(response, [401, 403], 'Unauthenticated admin request');
  });

  await request(base, adminPath, 'OPTIONS', {
    Origin: origin,
    'Access-Control-Request-Method': 'GET',
    'Access-Control-Request-Headers': 'authorization',
  }, response => {
    expectStatus(response, [200, 204], 'CORS preflight');
    expectCorsOrigin(response, origin, 'CORS preflight');
    if (!headerAllows(response, 'access-control-allow-methods', 'get') ||
        !headerAllows(response, 'access-control-allow-headers', 'authorization')) {
      throw new Error('CORS preflight: expected GET and the Authorization header to be allowed');
    }
  });

  const token = mintAdminToken({ sub: 'admin-live-verifier', expires: '2m' });
  await request(base, adminPath, 'GET', { Origin: origin, Authorization: `Bearer ${token}` }, async response => {
    expectStatus(response, [200], 'Authenticated admin request');
    expectCorsOrigin(response, origin, 'Authenticated admin response');
    if (!Array.isArray((await readJson(response, 'Authenticated admin response'))?.reports)) {
      throw new Error('Authenticated admin response: expected a reports array');
    }
  });
  console.log('PASS live checks: SQLite WAL, admin auth, and PWA CORS');
}

main().catch(error => {
  console.error(`FAIL ${error.code?.startsWith('ERR_PARSE_ARGS') ? usage : error.message}`);
  process.exitCode = 1;
});