'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

process.env.NODE_ENV = 'test';
process.env.ENTITY_HMAC_SECRET = 'test-v113-commercial-compliance-hmac-000000';
process.env.JWT_SECRET = 'test-v113-commercial-compliance-jwt';

const { createKnexInstance } = require('../db/knex');
const repositories = require('../repositories');
const sqlite = require('../repositories/sqliteDb');
const verified = require('../services/verifiedEntityService');
const ThreatFeedSyncService = require('../services/threatFeedSyncService');
const PublicStatsService = require('../services/publicStatsService');
const EntityNormalizer = require('../utils/entityNormalizer');
const { createUrlShield } = require('../services/urlShieldService');

const PUBLIC_DNS = async () => [{ address: '93.184.216.34', family: 4 }];
const FIXED_NOW = Date.parse('2026-12-27T00:00:00.000Z');

let db;
let globalFetchSpy;

beforeAll(async () => {
  globalFetchSpy = jest.spyOn(global, 'fetch').mockImplementation(() => {
    throw new Error('Unexpected real network call in v113 test!');
  });
  db = createKnexInstance(':memory:');
  sqlite.setDb(db);
  await repositories.ensureSchema();
  await verified.seed();
});

beforeEach(async () => {
  await db('entities').del();
  await db('sync_runs').del();
  await db('live_url_verifier_cache').del();
  PublicStatsService.clearCache();
});

afterAll(async () => {
  expect(globalFetchSpy).not.toHaveBeenCalled();
  globalFetchSpy.mockRestore();
  sqlite.setDb();
  await db?.destroy();
});

test('default syncAllFeeds() runs only commercial-safe sources and blocks all 7 non-commercial feeds', async () => {
  const calledUrls = [];
  const mockFetch = jest.fn(async (url) => {
    const u = String(url);
    calledUrls.push(u);
    if (u.includes('phishtank')) {
      const csv = 'phish_id,url,phish_detail_url,submission_time,verified,verification_time,online,target\n1,https://pt-v113.example.org/login,https://phishtank.org/,2026-12-27T00:00:00Z,yes,2026-12-27T00:01:00Z,yes,Bank\n';
      return { ok: true, status: 200, arrayBuffer: async () => zlib.gzipSync(Buffer.from(csv, 'utf8')) };
    }
    if (u.includes('hole.cert.pl')) {
      return { ok: true, status: 200, text: async () => 'cert-v113.example.org\n' };
    }
    throw new Error(`Disallowed upstream feed requested: ${u}`);
  });

  const defaultRun = await ThreatFeedSyncService.syncAllFeeds({ fetchImpl: mockFetch });
  const runSources = defaultRun.results.map((r) => r.source);
  expect(runSources).toEqual(
    expect.arrayContaining(['ojk_satgas_pasti', 'bappebti_illegal', 'phishtank', 'cert_pl_phishing'])
  );
  for (const blocked of [
    'openphish',
    'urlhaus_abuse_ch',
    'threatfox_abuse_ch',
    'hagezi_tif',
    'phishing_army',
    'phishing_database',
    'crypto_scam_domains',
  ]) {
    expect(runSources).not.toContain(blocked);
  }
  expect(calledUrls.some((u) => /openphish|urlhaus|threatfox|hagezi|phishing\.army|Phishing\.Database|eth-phishing-detect/i.test(u))).toBe(false);

  // Explicitly passing a non-commercial source without allowNonCommercial must be SKIPPED_LICENSE
  const explicitBlocked = await ThreatFeedSyncService.syncAllFeeds({
    sources: ['openphish', 'urlhaus_abuse_ch', 'threatfox_abuse_ch'],
    fetchImpl: mockFetch,
  });
  expect(explicitBlocked.results.every((r) => r.status === 'SKIPPED_LICENSE')).toBe(true);
});

test('purgeNonCommercialSources removes only non-commercial rows and protects regulatory, phishtank, cert_pl, community & verified_entities', async () => {
  const seedEntity = (domain, sourceName, sourceType = 'threat_feed', entityType = 'URL_DOMAIN') => {
    const norm = entityType === 'PHONE'
      ? EntityNormalizer.normalizePhone(domain)
      : EntityNormalizer.normalizeUrlOrDomain(domain);
    return {
      entityType,
      lookupHash: norm.lookupHash,
      maskedDisplay: norm.maskedDisplay,
      riskScore: 75,
      primaryCategory: entityType === 'PHONE' ? 'other' : 'phishing_url',
      sourceType,
      sourceName,
      normalizedDomain: entityType === 'PHONE' ? null : norm.domain,
      externalRef: 'test',
    };
  };

  await repositories.threatIntelRepo.upsertThreatEntitiesBatch([
    seedEntity('bad-op.test.invalid', 'openphish'),
    seedEntity('bad-uh.test.invalid', 'urlhaus_abuse_ch'),
    seedEntity('bad-tf.test.invalid', 'threatfox_abuse_ch'),
    seedEntity('bad-hz.test.invalid', 'hagezi_tif'),
    seedEntity('bad-pa.test.invalid', 'phishing_army'),
    seedEntity('bad-pd.test.invalid', 'phishing_database'),
    seedEntity('bad-cs.test.invalid', 'crypto_scam_domains'),
    seedEntity('ok-pt.test.invalid', 'phishtank'),
    seedEntity('ok-cp.test.invalid', 'cert_pl_phishing'),
    seedEntity('ok-ojk.test.invalid', 'ojk_satgas_pasti', 'regulatory_list'),
    seedEntity('ok-bap.test.invalid', 'bappebti_illegal', 'regulatory_list'),
    seedEntity('081234567899', 'community', 'community', 'PHONE'),
  ]);
  await repositories.threatIntelRepo.recordSyncRun({ sourceName: 'openphish', sourceLabel: 'OpenPhish', status: 'SUCCESS' });
  await repositories.threatIntelRepo.recordSyncRun({ sourceName: 'phishtank', sourceLabel: 'PhishTank', status: 'SUCCESS' });

  // Protected sources must refuse deletion
  await expect(
    repositories.threatIntelRepo.purgeNonCommercialSources(['ojk_satgas_pasti'])
  ).rejects.toThrow(/protected/i);

  const dry = await repositories.threatIntelRepo.purgeNonCommercialSources(
    ThreatFeedSyncService.NON_COMMERCIAL_SOURCES,
    { dryRun: true }
  );
  expect(dry.plannedEntitiesToDelete).toBe(7);
  expect(dry.plannedSyncRunsToDelete).toBe(1);

  const purged = await repositories.threatIntelRepo.purgeNonCommercialSources(
    ThreatFeedSyncService.NON_COMMERCIAL_SOURCES,
    { dryRun: false }
  );
  expect(purged.purgedEntities).toBe(7);
  expect(purged.purgedSyncRuns).toBe(1);

  for (const s of ThreatFeedSyncService.NON_COMMERCIAL_SOURCES) {
    expect(purged.afterCounts[s] || 0).toBe(0);
  }
  expect(purged.afterCounts.phishtank).toBe(1);
  expect(purged.afterCounts.cert_pl_phishing).toBe(1);
  expect(purged.afterCounts.ojk_satgas_pasti).toBe(1);
  expect(purged.afterCounts.bappebti_illegal).toBe(1);
  expect(purged.afterCounts.community).toBe(1);
  expect((await verified.list()).total).toBe(267);
});

test('Google Web Risk uses X-Goog-Api-Key header, skips cleanly without key, attaches advisoryNotice, and caches hits', async () => {
  const noKeyFetch = jest.fn();
  const skipShield = createUrlShield({
    repo: repositories.liveUrlVerifierRepo,
    fetchImpl: noKeyFetch,
    dnsLookup: PUBLIC_DNS,
    env: { NODE_ENV: 'production' },
    clock: () => FIXED_NOW,
  });
  expect((await skipShield.checkGoogleWebRisk('https://neutral-check.example.com')).status).toBe('skipped_no_key');
  expect(noKeyFetch).not.toHaveBeenCalled();

  const wrFetch = jest.fn(async (url, opts) => {
    const u = String(url);
    expect(u).toContain('https://webrisk.googleapis.com/v1/uris:search');
    expect(u).not.toContain('my-secret-wr-key');
    expect(opts.headers['X-Goog-Api-Key']).toBe('my-secret-wr-key');
    return {
      ok: true,
      status: 200,
      json: async () => ({ threat: { threatTypes: ['MALWARE', 'SOCIAL_ENGINEERING'] } }),
      body: { cancel: async () => {} },
    };
  });

  const shield = createUrlShield({
    repo: repositories.liveUrlVerifierRepo,
    fetchImpl: wrFetch,
    dnsLookup: PUBLIC_DNS,
    env: { NODE_ENV: 'production', GOOGLE_WEB_RISK_API_KEY: 'my-secret-wr-key' },
    clock: () => FIXED_NOW,
  });

  const first = await shield.checkGoogleWebRisk('https://phish-demo.example.org/login');
  expect(first.flagged).toBe(true);
  expect(first.cacheHit).toBe(false);
  expect(first.advisoryNotice).toMatch(/advisory/i);
  expect(first.advisoryNotice).toMatch(/Google Web Risk/i);

  const second = await shield.checkGoogleWebRisk('https://phish-demo.example.org/login');
  expect(second.flagged).toBe(true);
  expect(second.cacheHit).toBe(true);
  expect(second.advisoryNotice).toMatch(/Google Web Risk/i);
  expect(wrFetch).toHaveBeenCalledTimes(1);
});

test('zero references to safebrowsing.googleapis.com remain in backend/services/', () => {
  const servicesDir = path.resolve(__dirname, '../services');
  for (const name of fs.readdirSync(servicesDir)) {
    if (!name.endsWith('.js')) continue;
    const content = fs.readFileSync(path.join(servicesDir, name), 'utf8');
    expect(content).not.toMatch(/safebrowsing\.googleapis\.com/i);
    expect(content).not.toMatch(/GOOGLE_SAFE_BROWSING_API_KEY/);
  }
});
