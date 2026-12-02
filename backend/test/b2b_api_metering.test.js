// test/b2b_api_metering.test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const jwt = require('jsonwebtoken');

const JWT_SECRET = 'selidiki-b2b-test-jwt-secret';
const PILOT_KEY = 'env-pilot-backward-compat-key-01';

process.env.JWT_SECRET = JWT_SECRET;
process.env.ENTITY_HMAC_SECRET = 'selidiki-b2b-test-hmac-secret-32chars-min';
process.env.PILOT_API_KEYS = PILOT_KEY;
process.env.API_RATE_LIMIT_MAX = '1000';
process.env.ENTITY_CHECK_RATE_LIMIT_MAX = '1000';
process.env.SCAM_ANALYZE_RATE_LIMIT_MAX = '1000';

const defaultKnex = require('../db/knex');
const repositories = require('../repositories');
const app = require('../server');

describe('Phase 1 — B2B API Key Management, Monthly Quota Metering & Ops Metrics', () => {
  let tempDir;
  let testDb;
  let adminToken;
  let userToken;

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'selidiki-b2b-'));
    const dbPath = path.join(tempDir, 'b2b.sqlite');
    testDb = defaultKnex.createKnexInstance(dbPath);
    repositories.setDatabase(testDb);
    await repositories.ensureSchema();

    adminToken = jwt.sign({ uid: 'admin-ops-1', role: 'admin' }, JWT_SECRET, { expiresIn: '1h' });
    userToken = jwt.sign({ uid: 'regular-user-1', role: 'user' }, JWT_SECRET, { expiresIn: '1h' });
  });

  afterAll(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
    await testDb.raw('SELECT 1');
    repositories.setDatabase(null);
    await testDb.destroy();
    await defaultKnex.destroy().catch(() => {});
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  test('non-admin requests to /admin/api-keys and /admin/metrics return 401/403', async () => {
    const anonKeys = await request(app).get('/api/v1/admin/api-keys');
    expect(anonKeys.status).toBe(401);

    const userKeys = await request(app)
      .get('/api/v1/admin/api-keys')
      .set('Authorization', `Bearer ${userToken}`);
    expect(userKeys.status).toBe(403);

    const anonCreate = await request(app).post('/api/v1/admin/api-keys').send({
      clientName: 'Unauthorized Client',
      contactEmail: 'unauth@example.test',
    });
    expect(anonCreate.status).toBe(401);

    const userCreate = await request(app)
      .post('/api/v1/admin/api-keys')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ clientName: 'User Client', contactEmail: 'user@example.test' });
    expect(userCreate.status).toBe(403);

    const anonMetrics = await request(app).get('/api/v1/admin/metrics');
    expect(anonMetrics.status).toBe(401);

    const userMetrics = await request(app)
      .get('/api/v1/admin/metrics')
      .set('Authorization', `Bearer ${userToken}`);
    expect(userMetrics.status).toBe(403);
  });

  test('creates B2B API key once, stores only hash in DB, enforces monthly quota with X-Quota-* headers, and blocks after revoke', async () => {
    const createRes = await request(app)
      .post('/api/v1/admin/api-keys')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        clientName: 'Koperasi Nusantara Pilot',
        contactEmail: 'tech@koperasi.example.test',
        plan: 'UMKM_100',
        monthlyQuota: 3,
      });

    expect(createRes.status).toBe(201);
    expect(createRes.headers['cache-control']).toMatch(/no-store/);
    const { apiKey, record } = createRes.body;
    expect(apiKey).toMatch(/^slk_b2b_[a-f0-9]{32}$/);
    expect(record.keyPrefix).toBe(apiKey.slice(0, 14));
    expect(record.monthlyQuota).toBe(3);
    expect(record.status).toBe('ACTIVE');
    expect(record.keyHash).toBeUndefined();
    expect(record.key_hash).toBeUndefined();

    // Verify DB stores ONLY hash, never raw key
    const dbRow = await testDb('api_keys').where({ id: record.id }).first();
    expect(dbRow).toBeDefined();
    expect(dbRow.key_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(dbRow.key_hash).not.toBe(apiKey);
    expect(JSON.stringify(dbRow)).not.toContain(apiKey);

    // Listing keys never returns key_hash or raw key
    const listRes = await request(app)
      .get('/api/v1/admin/api-keys')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    const listed = listRes.body.apiKeys.find((k) => k.id === record.id);
    expect(listed).toBeDefined();
    expect(listed.usedCount).toBe(0);
    expect(listed.remainingCount).toBe(3);
    expect(JSON.stringify(listRes.body)).not.toContain(apiKey);
    expect(JSON.stringify(listRes.body)).not.toContain(dbRow.key_hash);

    // Request #1: entity/check -> 200, X-Quota-Limit: 3, X-Quota-Remaining: 2
    const r1 = await request(app)
      .post('/api/v1/entity/check')
      .set('X-API-Key', apiKey)
      .send({ type: 'PHONE', value: '081234567890' });
    expect(r1.status).toBe(200);
    expect(r1.headers['x-quota-limit']).toBe('3');
    expect(r1.headers['x-quota-remaining']).toBe('2');
    expect(new Date(r1.headers['x-quota-reset']).toISOString()).toBe(r1.headers['x-quota-reset']);

    // Request #2: scam/analyze -> 200, X-Quota-Remaining: 1
    const r2 = await request(app)
      .post('/api/v1/scam/analyze')
      .set('X-API-Key', apiKey)
      .send({ text: 'Wajib DP dulu, tidak bisa COD.', source: 'chat' });
    expect(r2.status).toBe(200);
    expect(r2.headers['x-quota-limit']).toBe('3');
    expect(r2.headers['x-quota-remaining']).toBe('1');

    // Request #3: entity/check -> 200, X-Quota-Remaining: 0
    const r3 = await request(app)
      .post('/api/v1/entity/check')
      .set('X-API-Key', apiKey)
      .send({ type: 'BANK_ACCOUNT', bankCode: 'BCA', value: '1234567890' });
    expect(r3.status).toBe(200);
    expect(r3.headers['x-quota-remaining']).toBe('0');

    // Request #4: exceeds quota -> 429 QUOTA_EXCEEDED
    const r4 = await request(app)
      .post('/api/v1/entity/check')
      .set('X-API-Key', apiKey)
      .send({ type: 'PHONE', value: '081234567890' });
    expect(r4.status).toBe(429);
    expect(r4.body.error).toBe('QUOTA_EXCEEDED');
    expect(r4.body.quotaLimit).toBe(3);
    expect(r4.body.quotaUsed).toBe(3);
    expect(r4.body.billingPeriod).toMatch(/^\d{4}-\d{2}$/);
    expect(r4.headers['x-quota-remaining']).toBe('0');

    // Increase quota via PATCH -> works again, then revoke -> immediately returns 401
    const patchQuota = await request(app)
      .patch(`/api/v1/admin/api-keys/${record.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ monthlyQuota: 5 });
    expect(patchQuota.status).toBe(200);
    expect(patchQuota.body.record.monthlyQuota).toBe(5);
    expect(patchQuota.body.record.remainingCount).toBe(2);

    const revokeRes = await request(app)
      .patch(`/api/v1/admin/api-keys/${record.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'REVOKED' });
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.body.record.status).toBe('REVOKED');
    expect(revokeRes.body.record.revokedAt).toBeTruthy();

    const afterRevoke = await request(app)
      .post('/api/v1/entity/check')
      .set('X-API-Key', apiKey)
      .send({ type: 'PHONE', value: '081234567890' });
    expect(afterRevoke.status).toBe(401);
    expect(afterRevoke.body.error).toBe('API_KEY_REVOKED');
  });

  test('enforces strict quota under concurrency (10 concurrent requests against quota = 5 -> exact 5x 200, 5x 429, 0 SQLITE_BUSY)', async () => {
    const created = await request(app)
      .post('/api/v1/admin/api-keys')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        clientName: 'Fintech Concurrency Pilot',
        contactEmail: 'ops@fintech.example.test',
        plan: 'CUSTOM',
        monthlyQuota: 5,
      });
    expect(created.status).toBe(201);
    const { apiKey, record } = created.body;

    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        request(app)
          .post('/api/v1/entity/check')
          .set('X-API-Key', apiKey)
          .send({ type: 'PHONE', value: `0813111100${String(i).padStart(2, '0')}` })
      )
    );

    const okCount = responses.filter((r) => r.status === 200).length;
    const limitedCount = responses.filter((r) => r.status === 429).length;
    const errorCount = responses.filter((r) => r.status >= 500).length;

    expect(errorCount).toBe(0);
    expect(okCount).toBe(5);
    expect(limitedCount).toBe(5);

    const usageRows = await testDb('api_usage_logs').where({ api_key_id: record.id });
    expect(usageRows).toHaveLength(5);
  });

  test('env-based PILOT_API_KEYS remain backward compatible and /admin/metrics aggregates live counts', async () => {
    const pilotRes = await request(app)
      .post('/api/v1/entity/check')
      .set('X-API-Key', PILOT_KEY)
      .send({ type: 'PHONE', value: '081299990001' });
    expect(pilotRes.status).toBe(200);
    expect(pilotRes.headers['x-quota-limit']).toBeUndefined();

    // Allow async lookup_logs & ENV_PILOT usage logging to settle
    await new Promise((resolve) => setTimeout(resolve, 60));
    await testDb.raw('SELECT 1');

    const metricsRes = await request(app)
      .get('/api/v1/admin/metrics')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(metricsRes.status).toBe(200);
    expect(metricsRes.headers['cache-control']).toMatch(/no-store/);
    expect(metricsRes.body.lookupsTotal).toBeGreaterThanOrEqual(8);
    expect(metricsRes.body.lookupsLast7d).toBeGreaterThanOrEqual(8);
    expect(metricsRes.body.b2bKeysActive).toBe(1);
    expect(metricsRes.body.b2bLookupsThisMonth).toBe(8);
    expect(Array.isArray(metricsRes.body.recentAuditLogs)).toBe(true);
    expect(metricsRes.body.recentAuditLogs.length).toBeGreaterThanOrEqual(3);
  });
});
