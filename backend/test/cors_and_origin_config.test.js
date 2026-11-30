const request = require('supertest');
const app = require('../server');
const { parseCorsOrigins, validateCorsOrigins } = require('../utils/corsOrigins');
const verifyProdEnv = require('../scripts/verifyProdEnv');
const { getDisputeUrl } = require('../utils/riskLabels');

describe('CORS origins, verifyProdEnv, and dynamic disputeUrl', () => {
  const savedCors = process.env.CORS_ORIGIN;

  afterEach(() => {
    if (savedCors === undefined) delete process.env.CORS_ORIGIN;
    else process.env.CORS_ORIGIN = savedCors;
  });

  test('parseCorsOrigins enforces explicit origins and fails closed in production when unset', () => {
    expect(parseCorsOrigins(undefined, 'production')).toEqual([]);
    expect(parseCorsOrigins('', 'production')).toEqual([]);
    expect(parseCorsOrigins(undefined, 'development')).toEqual(['http://localhost:5173', 'http://localhost:3000']);
    expect(parseCorsOrigins('https://selidiki-check.vercel.app/', 'production')).toEqual([
      'https://selidiki-check.vercel.app',
    ]);
    expect(parseCorsOrigins('https://a.vercel.app, https://b.vercel.app/', 'production')).toEqual([
      'https://a.vercel.app',
      'https://b.vercel.app',
    ]);
    expect(parseCorsOrigins('https://*.vercel.app', 'production')).toEqual([]);
    expect(parseCorsOrigins('*', 'production')).toEqual([]);
  });

  test('validateCorsOrigins accepts explicit origins and rejects wildcards or paths', () => {
    expect(validateCorsOrigins('https://selidiki-check.vercel.app')).toBe(true);
    expect(validateCorsOrigins('http://127.0.0.1:3000')).toBe(true);
    expect(validateCorsOrigins('https://*.vercel.app')).toBe(false);
    expect(validateCorsOrigins('*')).toBe(false);
    expect(validateCorsOrigins('https://selidiki-check.vercel.app/path')).toBe(false);
    expect(validateCorsOrigins('')).toBe(false);
  });

  test('verifyProdEnv validates CORS_ORIGIN strictly without weakening secrets checks', () => {
    const base = {
      ENTITY_HMAC_SECRET: '0123456789abcdef0123456789abcdef',
      JWT_SECRET: 'test-jwt-secret',
      PILOT_API_KEYS: 'pilot-key',
    };
    expect(() => verifyProdEnv({ ...base, CORS_ORIGIN: 'https://selidiki-check.vercel.app' }, { warn: false })).not.toThrow();
    expect(() => verifyProdEnv({ ...base, CORS_ORIGIN: 'https://*.vercel.app' }, { warn: false })).toThrow(/CORS_ORIGIN/);
  });

  test('getDisputeUrl resolves dynamically from explicit URL, APP_BASE_URL, or HTTPS CORS_ORIGIN', () => {
    expect(getDisputeUrl({ NODE_ENV: 'test' })).toBe('/sanggah');
    expect(getDisputeUrl({ CORS_ORIGIN: 'https://selidiki-check.vercel.app', NODE_ENV: 'production' })).toBe(
      'https://selidiki-check.vercel.app/sanggah'
    );
    expect(getDisputeUrl({
      APP_BASE_URL: 'https://preview.vercel.app/',
      CORS_ORIGIN: 'https://selidiki-check.vercel.app',
    })).toBe('https://preview.vercel.app/sanggah');
    expect(getDisputeUrl({
      SELIDIKI_DISPUTE_URL: 'https://custom.example/sanggah',
      APP_BASE_URL: 'https://preview.vercel.app',
    })).toBe('https://custom.example/sanggah');
  });

  test('server CORS middleware reflects configured *.vercel.app origin and blocks untrusted origins', async () => {
    process.env.CORS_ORIGIN = 'https://selidiki-check.vercel.app/';

    const preflightAllowed = await request(app)
      .options('/api/v1/admin/reports')
      .set('Origin', 'https://selidiki-check.vercel.app')
      .set('Access-Control-Request-Method', 'GET')
      .set('Access-Control-Request-Headers', 'authorization');
    expect([200, 204]).toContain(preflightAllowed.status);
    expect(preflightAllowed.headers['access-control-allow-origin']).toBe('https://selidiki-check.vercel.app');

    const preflightBlocked = await request(app)
      .options('/api/v1/admin/reports')
      .set('Origin', 'https://untrusted.example')
      .set('Access-Control-Request-Method', 'GET');
    expect(preflightBlocked.headers['access-control-allow-origin']).toBeUndefined();

    const liveRes = await request(app)
      .get('/live')
      .set('Origin', 'https://selidiki-check.vercel.app');
    expect(liveRes.status).toBe(200);
    expect(liveRes.headers['access-control-allow-origin']).toBe('https://selidiki-check.vercel.app');

    const blockedRes = await request(app)
      .get('/live')
      .set('Origin', 'https://other.vercel.app');
    expect(blockedRes.status).toBe(200);
    expect(blockedRes.headers['access-control-allow-origin']).toBeUndefined();
  });
});
