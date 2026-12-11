const request = require('supertest');
const jwt = require('jsonwebtoken');
const { createHmac } = require('node:crypto');
const { createKnexInstance } = require('../db/knex');
const { setDatabase, ensureSchema } = require('../repositories');
const { getSupportConfig } = require('../utils/supportConfig');
const VerifiedEntities = require('../services/verifiedEntityService');
const Search = require('../services/universalSearchService');
const Reply = require('../services/whatsappReplyService');
const Report = require('../services/reportService');
const app = require('../server');

const env = { ...process.env };
const secret = 'v110-test-only-hmac';
const fields = { slug: 'uji-warung', business_name: 'Warung Uji', category: 'warung_agent', plan_tier: 'warung_pilot_free', store_links: [], phone: '081123450089', bank_code: 'BCA', account_number: '0000120089', account_holder_name: 'Pemilik Uji' };
const admin = () => `Bearer ${jwt.sign({ uid: 'v110-admin', role: 'admin' }, process.env.JWT_SECRET || 'selidiki_secret_key_change_in_production')}`;
let db;
let fetchMock;
beforeAll(async () => {
  process.env.ENTITY_HMAC_SECRET = secret;
  process.env.MERCHANT_APPLY_RATE_MAX = '5';
  fetchMock = jest.spyOn(global, 'fetch').mockImplementation(() => { throw new Error('Unexpected external network'); });
  db = createKnexInstance(':memory:');
  setDatabase(db);
  await ensureSchema();
  await VerifiedEntities.seed();
});
afterAll(async () => {
  await new Promise(resolve => setImmediate(resolve));
  setDatabase();
  await db.destroy();
  expect(fetchMock).not.toHaveBeenCalled();
  jest.restoreAllMocks();
  for (const key of ['ENTITY_HMAC_SECRET', 'MERCHANT_APPLY_RATE_MAX', 'SELIDIKI_SUPPORT_URL']) {
    if (env[key] === undefined) delete process.env[key]; else process.env[key] = env[key];
  }
});

test.each(['', 'http://example.test', 'javascript:alert(1)', 'https:///example.test', 'https://x@y.test', 'https://x.test/a\nb'])('hides invalid support URL %j', url => {
  expect(getSupportConfig({ SELIDIKI_SUPPORT_URL: url })).toMatchObject({ enabled: false, url: null });
});

test('publishes only support config and appends one final line for high-risk lookups', async () => {
  process.env.SELIDIKI_SUPPORT_URL = 'https://saweria.co/selidiki-test';
  const config = await request(app).get('/api/v1/public/config').expect(200);
  expect(config.body.support).toMatchObject({ enabled: true, url: process.env.SELIDIKI_SUPPORT_URL });
  const lookup = jest.spyOn(Search, 'search');
  const empty = { matches: [], signals: [], extractedEntities: [], sourceAttribution: [] };
  lookup.mockResolvedValue({ ...empty, risk: { score: 80, label: 'RISIKO_TINGGI', breakdown: {} } });
  const line = `Merasa terbantu? Dukung server SELIDIKI: ${process.env.SELIDIKI_SUPPORT_URL}`;
  const reply = await Reply.lookup('dummy');
  expect(reply.split('\n').at(-1)).toBe(line);
  expect(reply.split('\n').filter(item => item === line)).toHaveLength(1);
  lookup.mockResolvedValue({ ...empty, risk: { score: 20, label: 'PERLU_DIWASPADAI', breakdown: {} } });
  expect(await Reply.lookup('dummy')).not.toContain(line);
  lookup.mockRestore();
});

test('application → admin → lookup → dynamic suspension on either channel; validates and limits writes', async () => {
  const post = data => request(app).post('/api/v1/merchants/apply').send(data);
  await post({}).expect(400);
  await post({ ...fields, website: 'spam' }).expect(400);
  const result = await post(fields).expect(201);
  expect(result.body).toMatchObject({ status: 'PENDING', verification_code: expect.stringMatching(/^SLD-[A-F0-9]{8}$/), amount_idr: 0 });
  await post(fields).expect(409);
  const paid = await post({ ...fields, slug: 'uji-tahunan', plan_tier: 'seller_12m_99k', phone: '081123450090', account_number: '0000120090' }).expect(201);
  expect(paid.body.amount_idr).toBe(99000);
  await post({ ...fields, slug: 'terbatas' }).expect(429);
  const stored = await db('merchants').where({ slug: fields.slug }).first();
  expect(stored.official_phone_hash).toBe(createHmac('sha256', secret).update('+6281123450089').digest('hex'));
  expect(stored.official_account_hash).toBe(createHmac('sha256', secret).update(`BCA:${fields.account_number}`).digest('hex'));
  expect(JSON.stringify(stored)).not.toContain(fields.account_number);
  const profile = `/api/v1/public/merchants/${fields.slug}`;
  await request(app).get(profile).expect(404);
  await request(app).get('/api/v1/admin/merchants').expect(401);
  const queue = await request(app).get('/api/v1/admin/merchants?status=PENDING').set('Authorization', admin()).expect(200);
  expect(queue.body.items).toHaveLength(2);
  expect(queue.text).not.toContain(stored.official_phone_hash);
  const patch = action => request(app).patch(`/api/v1/admin/merchants/${stored.id}/status`).set('Authorization', admin()).send({ action });
  await patch('APPROVE').expect(200);
  expect((await request(app).get(profile).expect(200)).body).toMatchObject({ status: 'VERIFIED', verified: true, activeReportCount: 0, expiresAt: expect.any(String) });
  const lookup = () => Search.search({ query: fields.phone, localOnly: true });
  expect((await lookup()).verified_merchant).toMatchObject({ slug: fields.slug, profile_url: `https://selidiki.id/toko/${fields.slug}` });
  expect((await Search.search({ query: `BCA ${fields.account_number}`, localOnly: true })).verified_merchant.slug).toBe(fields.slug);
  await Report.submitReport({ type: 'BANK_ACCOUNT', value: fields.account_number, bankCode: 'BCA', category: 'phishing', reporterId: 'v110-reporter', evidenceMetadata: { kind: 'screenshot' } });
  expect((await request(app).get(profile).expect(200)).body).toMatchObject({ status: 'UNDER_REVIEW', verified: false, trustBadge: null, activeReportCount: 1 });
  const suspended = await lookup();
  expect(suspended.merchant_status).toBe('UNDER_REVIEW');
  expect(suspended.verified_merchant).toBeUndefined();
  await patch('REVOKE').expect(200);
  expect((await request(app).get(profile).expect(200)).body.status).toBe('REVOKED');
});