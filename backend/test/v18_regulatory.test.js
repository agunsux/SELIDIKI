'use strict';

process.env.NODE_ENV = 'test';
process.env.ENTITY_HMAC_SECRET = 'test-v18-regulatory-synthetic-only-hmac-000';
process.env.JWT_SECRET = 'test-v18-regulatory-jwt';
const request = require('supertest');
const { createKnexInstance } = require('../db/knex');
const repositories = require('../repositories');
const sqlite = require('../repositories/sqliteDb');
const verified = require('../services/verifiedEntityService');
const sync = require('../services/threatFeedSyncService');
const search = require('../services/universalSearchService');
const stats = require('../services/publicStatsService');
const { parseAttachmentUrls } = require('../utils/regulatoryAttachment');
const { createVerifier } = require('../services/liveUrlVerifierService');
const app = require('../server');

let db;
let network;
beforeAll(async () => {
  network = jest.spyOn(global, 'fetch').mockImplementation(() => { throw new Error('Unexpected external network'); });
  db = createKnexInstance(':memory:');
  sqlite.setDb(db);
  await repositories.ensureSchema();
  expect(await verified.seed()).toBe(267);
  expect(await verified.seed()).toBe(267);
});
afterAll(async () => {
  expect(network).not.toHaveBeenCalled();
  network.mockRestore();
  sqlite.setDb();
  await db?.destroy();
});

test('read-only directory, banks and mobile metadata report a separate dated whitelist', async () => {
  const directory = await request(app).get('/api/v1/public/verified-entities?category=pindar_ojk&q=AdaKami').expect(200);
  expect(directory.body).toMatchObject({ scope: 'regulatory_whitelist', total: 1,
    items: [{ name: 'AdaKami', official_domains: ['adakami.id'], verified_as_of: '2026-08-14' }] });
  expect(directory.headers['cache-control']).toContain('max-age=300');
  await request(app).get('/api/v1/public/verified-entities?category=invalid').expect(400);
  const bank = await request(app).get('/api/v1/public/banks?q=CENAIDJA').expect(200);
  expect(bank.body.items).toMatchObject([{ bank_code: '014', bank_bic: 'CENAIDJA' }]);
  stats.clearCache();
  const mobile = await request(app).get('/api/v1/mobile/bootstrap-meta').expect(200);
  expect(mobile.body.counts.regulatory_whitelist).toEqual({
    pindar_ojk: 94, crypto_ojk: 28, bank_id: 104, ewallet_bi: 16, sekuritas_ojk: 25,
  });
});

test('separates official domains, impersonation, unknowns, and exact blocked URLs', async () => {
  const run = (query) => search.search({ query, localOnly: true });
  expect((await run('AdaKami')).status).toBe('verified_legal');
  expect((await run('https://www.adakami.id')).status).toBe('verified_legal');
  expect((await run('https://adakami-bonus.example.net')).status).toBe('high_risk');
  expect((await run('https://directory-v18.example.net')).status).toBe('unreported');
  const items = parseAttachmentUrls([
    '1 https://adakami.id/blocked-example', '2 https://adakami.id/blocked-example',
    '3 https://t.me/example', '4 https://directory-v18.example.net/?path=blocked',
    'Impersonasi', '1 https://impersonation-only.example.net',
  ].join('\n'), { source_reference: 'https://ojk.go.id/' });
  expect(items).toHaveLength(1);
  const records = sync.parseOjkSatgasItems(items).records;
  expect(records).toMatchObject([{ normalizedDomain: null, sourceName: 'ojk_satgas_pasti' }]);
  await repositories.threatIntelRepo.upsertThreatEntitiesBatch(records);
  await repositories.threatIntelRepo.upsertThreatEntitiesBatch(records.map((record) => ({ ...record, riskScore: 99, sourceName: 'openphish', sourceType: 'threat_feed' })));
  expect((await run('https://adakami.id/blocked-example')).status).toBe('confirmed_illegal');
  expect((await run('https://adakami.id/other-example')).status).toBe('verified_legal');
});

test('HaGeZi cap applies after deduplication', () => {
  const payload = ['# comment', 'v18-0.example.net', ...Array.from({ length: 12010 }, (_, i) => `v18-${i}.example.net`)].join('\n');
  const { records } = sync.parseHageziDomains(payload, { maxItems: 13000 });
  expect(records).toHaveLength(12000);
  expect(new Set(records.map((record) => record.lookupHash)).size).toBe(12000);
});

test('optional verifier sends origin only via X-Goog-Api-Key; disabled, sensitive and failed requests give no signal', async () => {
  const repo = { get: jest.fn().mockResolvedValue(null), put: jest.fn().mockResolvedValue(null) };
  const fetchImpl = jest.fn().mockRejectedValue(new Error('provider unavailable'));
  const env = { GOOGLE_WEB_RISK_API_KEY: 'test-key' };
  const verify = createVerifier({ repo, fetchImpl, env });
  expect(await verify('https://provider-fixture.example.net/private')).toEqual([]);
  expect(fetchImpl).not.toHaveBeenCalled();
  env.ENABLE_NONCOMMERCIAL_URL_VERIFIERS = 'true';
  expect(await verify('https://provider-fixture.example.net/private?token=secret')).toEqual([]);
  expect(fetchImpl).not.toHaveBeenCalled();
  expect(await verify('https://provider-fixture.example.net/private')).toEqual([]);
  expect(fetchImpl.mock.calls[0][0].searchParams.get('uri')).toBe('https://provider-fixture.example.net/');
  expect(fetchImpl.mock.calls[0][1].headers['X-Goog-Api-Key']).toBe('test-key');
  expect(String(fetchImpl.mock.calls[0][0])).not.toContain('test-key');
  expect(repo.put).not.toHaveBeenCalled();
});