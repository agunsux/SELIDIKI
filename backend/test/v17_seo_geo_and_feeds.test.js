'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const express = require('express');
const request = require('supertest');
const knex = require('../db/knex');
const { ensureSchema, setDatabase } = require('../repositories');
const { resetMigrationCache } = require('../db/sqliteMigrations');
const ThreatFeedSyncService = require('../services/threatFeedSyncService');
const PublicStatsService = require('../services/publicStatsService');
const OjkDirectoryService = require('../services/ojkDirectoryService');
const v1HardenedRoutes = require('../routes/v1Hardened');
const {
  validateIndexNowKey,
  buildIndexNowPayload,
  submitIndexNow,
} = require('../utils/indexNow');

describe('SELIDIKI v1.7 — Compliant Threat-Intel Feeds, OJK Directory, Stats Scope & IndexNow', () => {
  let db;
  let app;
  let liveFetchSpy;
  let origHmac;

  beforeAll(async () => {
    origHmac = process.env.ENTITY_HMAC_SECRET;
    process.env.ENTITY_HMAC_SECRET = 'test-hmac-secret-v17-32-chars-minimum';

    db = knex.createKnexInstance(':memory:');
    setDatabase(db);
    await ensureSchema();

    app = express();
    app.use(express.json());
    app.use('/api/v1', v1HardenedRoutes);
    app.use((err, _req, res, _next) => {
      const status = err?.statusCode || err?.status || 500;
      res.status(status).json({ error: err?.code || 'ERROR', message: err?.message || 'Error' });
    });
  });

  beforeEach(async () => {
    await db('sync_runs').del();
    await db('entities').del();
    PublicStatsService.clearCache();
    OjkDirectoryService.clearCache();
    liveFetchSpy = jest.spyOn(global, 'fetch').mockImplementation(() => {
      throw new Error('Live external network fetch is forbidden inside unit tests');
    });
  });

  afterEach(() => {
    if (liveFetchSpy) liveFetchSpy.mockRestore();
  });

  afterAll(async () => {
    setDatabase();
    resetMigrationCache(db);
    await db.destroy();
    if (origHmac === undefined) delete process.env.ENTITY_HMAC_SECRET;
    else process.env.ENTITY_HMAC_SECRET = origHmac;
    await knex.destroy().catch(() => {});
  });

  function createMockFeedFetch({ failPhishingDb = false } = {}) {
    return jest.fn(async (url) => {
      const target = String(url);
      if (target.includes('urlhaus')) {
        return {
          ok: true,
          status: 200,
          text: async () => 'https://dropper.v17-test.invalid/payload.apk\nhttps://mal-host.v17-test.invalid/bin',
        };
      }
      if (target.includes('openphish')) {
        return {
          ok: true,
          status: 200,
          text: async () => 'https://openphish-demo.v17-test.invalid/login\n',
        };
      }
      if (target.includes('phishtank')) {
        const csv = 'phish_id,url,phish_detail_url,submission_time,verified,verification_time,online,target\n100,https://pt-demo.v17-test.invalid/bank,https://phishtank.org/,2026-12-07T00:00:00Z,yes,2026-12-07T00:01:00Z,yes,Bank\n';
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => zlib.gzipSync(Buffer.from(csv, 'utf8')),
        };
      }
      if (target.includes('phishing-filter-domains') || target.includes('threatfox')) {
        return {
          ok: true,
          status: 200,
          text: async () => '# Comment\ntfox-phish.v17-test.invalid\ntfox-phish.v17-test.invalid\nhttps://tfox-apk.v17-test.invalid/app.apk\n',
        };
      }
      if (target.includes('Phishing.Database') || target.includes('phishing-domains')) {
        if (failPhishingDb) {
          return { ok: false, status: 503, text: async () => 'Unavailable' };
        }
        return {
          ok: true,
          status: 200,
          text: async () => 'pdb-active.v17-test.invalid\npdb-active-2.v17-test.invalid\n',
        };
      }
      if (target.includes('eth-phishing-detect') || target.includes('scamsniffer')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            version: 2,
            blacklist: ['crypto-drain.v17-test.invalid', 'web3-airdrop.v17-test.invalid'],
          }),
        };
      }
      if (target.includes('tif.mini-onlydomains')) {
        return { ok: true, status: 200, text: async () => 'tif.v17-test.invalid\ntif.v17-test.invalid\n' };
      }
      if (target.includes('hole.cert.pl')) {
        return { ok: true, status: 200, text: async () => '# CERT.PL\ncertpl-demo.v17-test.invalid\n' };
      }
      if (target.includes('phishing.army')) {
        return { ok: true, status: 200, text: async () => '# Phishing Army\nphisharmy-demo.v17-test.invalid\n' };
      }
      return { ok: false, status: 404, text: async () => 'Not found' };
    });
  }

  test('syncs all 11 compliant sources idempotently with deduplication and separates Indonesia vs global stats', async () => {
    const mockFetch = createMockFeedFetch();
    const allLegacySources = [
      'ojk_satgas_pasti', 'bappebti_illegal', 'hagezi_tif', 'openphish', 'urlhaus_abuse_ch',
      'phishtank', 'threatfox_abuse_ch', 'phishing_database', 'crypto_scam_domains', 'cert_pl_phishing', 'phishing_army',
    ];
    const outcome = await ThreatFeedSyncService.syncAllFeeds({ sources: allLegacySources, fetchImpl: mockFetch, allowNonCommercial: true });

    expect(outcome.sourcesAttempted).toBe(11);
    expect(outcome.sourcesSucceeded).toBe(11);
    expect(liveFetchSpy).not.toHaveBeenCalled();

    // Verify new feeds stored cleanly
    const tfoxRow = await db('entities').where({ normalized_domain: 'tfox-phish.v17-test.invalid' }).first();
    expect(tfoxRow).toBeTruthy();
    expect(tfoxRow.source_name).toBe('threatfox_abuse_ch');

    const pdbRow = await db('entities').where({ normalized_domain: 'pdb-active.v17-test.invalid' }).first();
    expect(pdbRow).toBeTruthy();
    expect(pdbRow.source_name).toBe('phishing_database');

    const cryptoRow = await db('entities').where({ normalized_domain: 'crypto-drain.v17-test.invalid' }).first();
    expect(cryptoRow).toBeTruthy();
    expect(cryptoRow.source_name).toBe('crypto_scam_domains');

    // Second run deduplicates cleanly
    const totalAfterFirst = Number((await db('entities').count('* as cnt').first()).cnt);
    const secondRun = await ThreatFeedSyncService.syncAllFeeds({ sources: allLegacySources, fetchImpl: mockFetch, allowNonCommercial: true });
    const totalAfterSecond = Number((await db('entities').count('* as cnt').first()).cnt);
    expect(secondRun.totalIngested).toBe(0);
    expect(totalAfterSecond).toBe(totalAfterFirst);

    // Check /api/v1/stats/public scope separation
    PublicStatsService.clearCache();
    const statsRes = await request(app).get('/api/v1/stats/public').expect(200);
    expect(statsRes.body.by_scope).toBeDefined();
    expect(statsRes.body.by_scope.indonesia_local.label).toBe('Data Lokal & Resmi Indonesia');
    expect(statsRes.body.by_scope.indonesia_local.ojk_satgas_pasti).toBeGreaterThanOrEqual(80);
    expect(statsRes.body.by_scope.global_threat_intel.label).toBe('Indikator Ancaman Global');
    expect(statsRes.body.by_scope.global_threat_intel.total).toBe(13);
    expect(statsRes.body.by_source.find((s) => s.source === 'ojk_satgas_pasti').scope).toBe('indonesia_local');
    expect(statsRes.body.by_source.find((s) => s.source === 'crypto_scam_domains').scope).toBe('global_threat_intel');
  });

  test('gracefully skips a failing new feed without breaking remaining feeds and passes compliance source check', async () => {
    const mockFetch = createMockFeedFetch({ failPhishingDb: true });
    const allLegacySources = [
      'ojk_satgas_pasti', 'bappebti_illegal', 'hagezi_tif', 'openphish', 'urlhaus_abuse_ch',
      'phishtank', 'threatfox_abuse_ch', 'phishing_database', 'crypto_scam_domains', 'cert_pl_phishing', 'phishing_army',
    ];
    const outcome = await ThreatFeedSyncService.syncAllFeeds({ sources: allLegacySources, fetchImpl: mockFetch, allowNonCommercial: true });

    expect(outcome.sourcesAttempted).toBe(11);
    expect(outcome.sourcesSucceeded).toBe(10);

    const bySrc = Object.fromEntries(outcome.results.map((r) => [r.source, r]));
    expect(bySrc.phishing_database.status).toBe('SKIPPED');
    expect(bySrc.threatfox_abuse_ch.status).toBe('SUCCESS');
    expect(bySrc.crypto_scam_domains.status).toBe('SUCCESS');

    const syncSourceCode = fs.readFileSync(
      path.resolve(__dirname, '../services/threatFeedSyncService.js'),
      'utf8'
    );
    expect(syncSourceCode).not.toMatch(/kredibel|getcontact|truecaller|cekrekening|aduannomor/i);
  });

  test('public OJK Satgas PASTI directory endpoints support listing, filtering, detail, and 404', async () => {
    const listRes = await request(app).get('/api/v1/public/ojk-entities').expect(200);
    expect(listRes.headers['cache-control']).toContain('s-maxage=300');
    expect(listRes.body.countsByCategory.total).toBeGreaterThanOrEqual(80);
    expect(listRes.body.items.length).toBeGreaterThanOrEqual(80);

    const filterRes = await request(app)
      .get('/api/v1/public/ojk-entities?category=pinjol_ilegal&q=dana')
      .expect(200);
    expect(filterRes.body.items.length).toBeGreaterThan(0);
    expect(filterRes.body.items.every((item) => item.category === 'pinjol_ilegal')).toBe(true);

    const detailRes = await request(app).get('/api/v1/public/ojk-entities/dana-siap').expect(200);
    expect(detailRes.body.entity).toMatchObject({
      slug: 'dana-siap',
      name: 'Dana Siap',
      category: 'pinjol_ilegal',
      authority: 'OJK Satgas PASTI',
    });
    expect(Array.isArray(detailRes.body.related)).toBe(true);

    await request(app).get('/api/v1/public/ojk-entities/tidak-ada-entitas-ini').expect(404);

    // Circular related selection ensures every entity receives incoming sibling links
    const incoming = new Set();
    for (const item of listRes.body.items) {
      const detail = OjkDirectoryService.getEntityBySlug(item.slug);
      expect(detail.related.length).toBeGreaterThanOrEqual(1);
      expect(detail.related.every((rel) => rel.slug !== item.slug)).toBe(true);
      for (const rel of detail.related) incoming.add(rel.slug);
    }
    expect(incoming.size).toBe(listRes.body.items.length);
  });

  test('internal SSR public read bypass only allows GET on allowlisted public paths with valid internal key', () => {
    const { isInternalSsrPublicRead } = require('../middleware/internalApiAuth');
    const origKey = process.env.SELIDIKI_INTERNAL_API_KEY;
    process.env.SELIDIKI_INTERNAL_API_KEY = 'unit-test-internal-key-xyz';
    const makeReq = (method, originalUrl, key) => ({
      method,
      originalUrl,
      get: (name) => (name.toLowerCase() === 'x-internal-api-key' ? key : undefined),
    });
    try {
      expect(isInternalSsrPublicRead(makeReq('GET', '/api/v1/public/ojk-entities?limit=500', 'unit-test-internal-key-xyz'))).toBe(true);
      expect(isInternalSsrPublicRead(makeReq('GET', '/api/v1/public/ojk-entities/dana-siap', 'unit-test-internal-key-xyz'))).toBe(true);
      expect(isInternalSsrPublicRead(makeReq('GET', '/api/v1/blog-sitemap', 'unit-test-internal-key-xyz'))).toBe(true);
      expect(isInternalSsrPublicRead(makeReq('GET', '/api/v1/blog/cara-cek', 'unit-test-internal-key-xyz'))).toBe(true);
      expect(isInternalSsrPublicRead(makeReq('GET', '/api/v1/public/ojk-entities', undefined))).toBe(false);
      expect(isInternalSsrPublicRead(makeReq('GET', '/api/v1/public/ojk-entities', 'wrong-key'))).toBe(false);
      expect(isInternalSsrPublicRead(makeReq('POST', '/api/v1/public/ojk-entities', 'unit-test-internal-key-xyz'))).toBe(false);
      expect(isInternalSsrPublicRead(makeReq('GET', '/api/v1/merchants/foo', 'unit-test-internal-key-xyz'))).toBe(false);
    } finally {
      if (origKey === undefined) delete process.env.SELIDIKI_INTERNAL_API_KEY;
      else process.env.SELIDIKI_INTERNAL_API_KEY = origKey;
    }
  });

  test('IndexNow helper validates keys, builds deduplicated payloads, skips when unset, and posts mocked payload', async () => {
    expect(validateIndexNowKey('short')).toBeNull();
    expect(validateIndexNowKey('selidiki-indexnow-key-2026')).toBe('selidiki-indexnow-key-2026');

    const skipped = await submitIndexNow({ key: '', urls: ['https://selidiki.id/'] });
    expect(skipped.status).toBe('SKIPPED');

    const payload = buildIndexNowPayload({
      origin: 'https://selidiki.id',
      key: 'selidiki-indexnow-key-2026',
      urls: [
        'https://selidiki.id/',
        'https://selidiki.id/',
        'https://selidiki.id/pinjol-ilegal',
        'https://other-domain.example/hack',
      ],
    });
    expect(payload.host).toBe('selidiki.id');
    expect(payload.keyLocation).toBe('https://selidiki.id/selidiki-indexnow-key-2026.txt');
    expect(payload.urlList).toEqual(['https://selidiki.id/', 'https://selidiki.id/pinjol-ilegal']);

    const mockPost = jest.fn(async () => ({ ok: true, status: 202 }));
    const submitted = await submitIndexNow({
      origin: 'https://selidiki.id',
      key: 'selidiki-indexnow-key-2026',
      urls: ['https://selidiki.id/', 'https://selidiki.id/modus'],
      fetchImpl: mockPost,
    });
    expect(submitted).toMatchObject({ status: 'SUBMITTED', httpStatus: 202, submitted: 2 });
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(liveFetchSpy).not.toHaveBeenCalled();
  });
});
