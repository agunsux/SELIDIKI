'use strict';

process.env.NODE_ENV = 'test';
process.env.ENTITY_HMAC_SECRET = 'test-v112-url-shield-synthetic-hmac-secret-000';
process.env.JWT_SECRET = 'test-v112-url-shield-jwt-secret';

const { createKnexInstance } = require('../db/knex');
const repositories = require('../repositories');
const sqlite = require('../repositories/sqliteDb');
const verified = require('../services/verifiedEntityService');
const EntityNormalizer = require('../utils/entityNormalizer');
const UniversalSearchService = require('../services/universalSearchService');
const {
  createUrlShield,
  isPrivateOrReservedIp,
  isShortenerHost,
  getRegistrableDomain,
} = require('../services/urlShieldService');

const PUBLIC_DNS = async () => [{ address: '93.184.216.34', family: 4 }];
const FIXED_NOW = Date.parse('2026-12-27T00:00:00.000Z');

function jsonRes(body, status = 200, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k) => headers[String(k).toLowerCase()] || null },
    json: async () => body,
    body: { cancel: async () => {} },
  };
}

let db;
let globalFetchSpy;

beforeAll(async () => {
  globalFetchSpy = jest.spyOn(global, 'fetch').mockImplementation(() => {
    throw new Error('Unexpected real network call in v112 test!');
  });
  db = createKnexInstance(':memory:');
  sqlite.setDb(db);
  await repositories.ensureSchema();
  await verified.seed();

  // Seed one local phishing domain in SQLite for shortener re-check test
  const evilNorm = EntityNormalizer.normalizeUrlOrDomain('https://evil-phish-target.xyz/login');
  await repositories.threatIntelRepo.upsertThreatEntitiesBatch([
    {
      entityType: 'URL_DOMAIN',
      lookupHash: evilNorm.lookupHash,
      maskedDisplay: evilNorm.maskedDisplay,
      riskScore: 95,
      primaryCategory: 'phishing_url',
      sourceType: 'threat_feed',
      sourceName: 'phishtank',
      normalizedDomain: evilNorm.domain,
      externalRef: 'https://phishtank.org/',
    },
  ]);
});

afterAll(async () => {
  expect(globalFetchSpy).not.toHaveBeenCalled();
  globalFetchSpy.mockRestore();
  sqlite.setDb();
  await db?.destroy();
});

beforeEach(async () => {
  await db('live_url_verifier_cache').del();
  delete process.env.ENABLE_REALTIME_URL_SHIELD;
  delete process.env.GOOGLE_WEB_RISK_API_KEY;
  delete process.env.URLSCAN_API_KEY;
  delete process.env.ENABLE_URLSCAN_DOMAIN_SEARCH;
});

test('SSRF guard blocks loopback, private RFC1918, metadata, IPv6 internal, and DNS resolving to internal IP', async () => {
  expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true);
  expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true);
  expect(isPrivateOrReservedIp('10.0.0.1')).toBe(true);
  expect(isPrivateOrReservedIp('172.16.5.4')).toBe(true);
  expect(isPrivateOrReservedIp('192.168.1.1')).toBe(true);
  expect(isPrivateOrReservedIp('0.0.0.0')).toBe(true);
  expect(isPrivateOrReservedIp('::1')).toBe(true);
  expect(isPrivateOrReservedIp('fc00::1')).toBe(true);
  expect(isPrivateOrReservedIp('fe80::1')).toBe(true);
  expect(isPrivateOrReservedIp('::ffff:127.0.0.1')).toBe(true);
  expect(isPrivateOrReservedIp('93.184.216.34')).toBe(false);

  const fetchMock = jest.fn();
  const shield = createUrlShield({
    repo: repositories.liveUrlVerifierRepo,
    fetchImpl: fetchMock,
    dnsLookup: PUBLIC_DNS,
    env: { NODE_ENV: 'production' },
    clock: () => FIXED_NOW,
  });

  for (const blockedUrl of [
    'http://127.0.0.1:3004/health',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.1/admin',
    'http://[::1]/secret',
    'file:///etc/passwd',
    'http://localhost/health',
  ]) {
    const res = await shield.resolveTarget(blockedUrl);
    expect(res.ssrfBlocked).toBe(true);
    expect(res.finalUrl).toBeNull();
  }
  expect(fetchMock).not.toHaveBeenCalled();

  // Redirect hop pointing to AWS metadata must be blocked on hop 2
  const redirectToMeta = jest.fn().mockResolvedValueOnce(
    jsonRes({}, 302, { location: 'http://169.254.169.254/latest/meta-data/' })
  );
  const hopShield = createUrlShield({
    repo: repositories.liveUrlVerifierRepo,
    fetchImpl: redirectToMeta,
    dnsLookup: PUBLIC_DNS,
    env: { NODE_ENV: 'production' },
    clock: () => FIXED_NOW,
  });
  const hopRes = await hopShield.resolveTarget('https://bit.ly/evil-meta');
  expect(hopRes.ssrfBlocked).toBe(true);
  expect(hopRes.blockReason).toBe('SSRF_BLOCKED_IP');
  expect(hopRes.finalUrl).toBeNull();
  expect(redirectToMeta).toHaveBeenCalledTimes(1);

  // Domain whose DNS resolves to private IP must be blocked before fetch
  const dnsEvilFetch = jest.fn();
  const dnsEvilShield = createUrlShield({
    repo: repositories.liveUrlVerifierRepo,
    fetchImpl: dnsEvilFetch,
    dnsLookup: async () => [{ address: '10.20.30.40', family: 4 }],
    env: { NODE_ENV: 'production' },
    clock: () => FIXED_NOW,
  });
  const dnsRes = await dnsEvilShield.resolveTarget('https://rebind.public-demo.com/go');
  expect(dnsRes.ssrfBlocked).toBe(true);
  expect(dnsRes.blockReason).toBe('SSRF_BLOCKED_RESOLVED_IP');
  expect(dnsEvilFetch).not.toHaveBeenCalled();
});

test('unshortens bit.ly -> local phishing domain in SQLite and flags RISIKO_TINGGI', async () => {
  expect(isShortenerHost('bit.ly')).toBe(true);
  expect(isShortenerHost('s.id')).toBe(true);
  expect(isShortenerHost('ojk.go.id')).toBe(false);

  const fetchMock = jest.fn(async (url) => {
    const u = String(url);
    if (u.startsWith('https://bit.ly/test-phish')) {
      return jsonRes({}, 302, { location: 'https://evil-phish-target.xyz/login?ref=wa' });
    }
    if (u.startsWith('https://evil-phish-target.xyz/')) {
      return jsonRes({}, 200);
    }
    throw new Error(`Unexpected mocked URL: ${u}`);
  });

  // Wire default global.fetch mock temporarily? Better: spy on urlShieldService module or swap env + stub global.fetch for this test
  globalFetchSpy.mockImplementation(async (url, opts) => {
    const u = String(url);
    if (u.includes('bit.ly/test-phish')) {
      return jsonRes({}, 302, { location: 'https://evil-phish-target.xyz/login?ref=wa' });
    }
    if (u.includes('evil-phish-target.xyz')) {
      return jsonRes({}, 200);
    }
    if (u.includes('rdap.org/domain/evil-phish-target.xyz')) {
      return jsonRes({ events: [{ eventAction: 'registration', eventDate: '2026-12-22T00:00:00Z' }] }, 200);
    }
    return fetchMock(url, opts);
  });

  // Mock dns lookup inside node:dns/promises for this search call
  const dnsPromises = require('node:dns/promises');
  const dnsSpy = jest.spyOn(dnsPromises, 'lookup').mockImplementation(PUBLIC_DNS);
  process.env.ENABLE_REALTIME_URL_SHIELD = 'true';

  try {
    const result = await UniversalSearchService.search({ query: 'https://bit.ly/test-phish' });
    expect(result.status).toBe('high_risk');
    expect(result.risk.label).toBe('RISIKO_TINGGI');
    expect(result.risk.score).toBeGreaterThanOrEqual(95);
    expect(result.urlShield.isShortener).toBe(true);
    expect(result.urlShield.finalDomain).toBe('evil-phish-target.xyz');
    expect(result.urlShield.redirectHops.length).toBe(2);
    expect(result.matches.some((m) => m.source === 'phishtank')).toBe(true);
  } finally {
    dnsSpy.mockRestore();
    globalFetchSpy.mockClear();
    globalFetchSpy.mockImplementation(() => {
      throw new Error('Unexpected real network call in v112 test!');
    });
  }
});

test('RDAP .id (rdap.pandi.id) & global (rdap.org) age scoring, neutral old domain, timeout fallback, and cache hit', async () => {
  expect(getRegistrableDomain('login.cek-akun.co.id')).toBe('cek-akun.co.id');
  expect(getRegistrableDomain('sub.example.com')).toBe('example.com');

  const fetchMock = jest.fn(async (url) => {
    const u = String(url);
    if (u === 'https://rdap.pandi.id/rdap/domain/baru-banget.co.id') {
      // 5 days old relative to FIXED_NOW
      return jsonRes({ events: [{ eventAction: 'registration', eventDate: '2026-12-22T00:00:00Z' }] }, 200);
    }
    if (u === 'https://rdap.org/domain/situs-lama.com') {
      // 1000 days old
      return jsonRes({ events: [{ eventAction: 'registration', eventDate: '2024-04-01T00:00:00Z' }] }, 200);
    }
    if (u === 'https://rdap.org/domain/timeout-domain.com') {
      throw new Error('Timeout');
    }
    throw new Error(`Unexpected RDAP URL: ${u}`);
  });

  const shield = createUrlShield({
    repo: repositories.liveUrlVerifierRepo,
    fetchImpl: fetchMock,
    dnsLookup: PUBLIC_DNS,
    env: { NODE_ENV: 'production' },
    clock: () => FIXED_NOW,
  });

  // 5-day-old .id domain triggers +20 risk signal from rdap.pandi.id
  const young = await shield.lookupRdapDomainAge('login.baru-banget.co.id');
  expect(young.rdapStatus).toBe('ok');
  expect(young.rdapSource).toBe('rdap.pandi.id');
  expect(young.domainAgeDays).toBe(5);
  expect(young.cacheHit).toBe(false);

  const youngSignals = await shield.inspectExternalSignals({
    targetUrl: 'https://login.baru-banget.co.id',
    targetDomain: 'login.baru-banget.co.id',
  });
  expect(youngSignals.rdap.cacheHit).toBe(true); // served from SQLite cache!
  expect(youngSignals.signals[0]).toMatchObject({ code: 'DOMAIN_VERY_NEW', weight: 20 });
  expect(fetchMock).toHaveBeenCalledTimes(1); // 2nd call hit live_url_verifier_cache

  // 1000-day-old .com domain adds 0 penalty signals
  const oldSignals = await shield.inspectExternalSignals({
    targetUrl: 'https://situs-lama.com',
    targetDomain: 'situs-lama.com',
  });
  expect(oldSignals.rdap.domainAgeDays).toBe(1000);
  expect(oldSignals.signals).toHaveLength(0);

  // Timeout degrades gracefully to unavailable
  const failRes = await shield.lookupRdapDomainAge('timeout-domain.com');
  expect(failRes.rdapStatus).toBe('unavailable');
  expect(failRes.domainAgeDays).toBeNull();
});

test('Google Web Risk & URLScan.io gracefully skip when unset, Web Risk uses X-Goog-Api-Key + advisoryNotice, and URLScan sends hostname only', async () => {
  const fetchNoKey = jest.fn();
  const skipShield = createUrlShield({
    repo: repositories.liveUrlVerifierRepo,
    fetchImpl: fetchNoKey,
    dnsLookup: PUBLIC_DNS,
    env: { NODE_ENV: 'production' },
    clock: () => FIXED_NOW,
  });

  const skipWr = await skipShield.checkGoogleWebRisk('https://clean-site.example.com');
  const skipUs = await skipShield.checkUrlscanPublicDomain('clean-site.example.com');
  expect(skipWr.status).toBe('skipped_no_key');
  expect(skipUs.status).toBe('skipped_disabled');
  expect(fetchNoKey).not.toHaveBeenCalled();

  const fetchActive = jest.fn(async (url, opts) => {
    const u = String(url);
    if (u.startsWith('https://webrisk.googleapis.com/v1/uris:search')) {
      expect(u).not.toContain('synthetic-webrisk-key');
      expect(opts?.headers?.['X-Goog-Api-Key']).toBe('synthetic-webrisk-key');
      return jsonRes({ threat: { threatTypes: ['SOCIAL_ENGINEERING'] } }, 200);
    }
    if (u.startsWith('https://urlscan.io/api/v1/search/')) {
      // Assert read-only domain-only query (no path, no secret token!)
      const parsed = new URL(u);
      expect(parsed.searchParams.get('q')).toBe('domain:suspect-portal.example.org');
      expect(u).not.toContain('secret-token');
      return jsonRes({
        results: [{ page: { domain: 'suspect-portal.example.org' }, verdicts: { overall: { malicious: true } } }],
      }, 200);
    }
    throw new Error(`Unexpected URL: ${u}`);
  });

  const activeShield = createUrlShield({
    repo: repositories.liveUrlVerifierRepo,
    fetchImpl: fetchActive,
    dnsLookup: PUBLIC_DNS,
    env: {
      NODE_ENV: 'production',
      GOOGLE_WEB_RISK_API_KEY: 'synthetic-webrisk-key',
      URLSCAN_API_KEY: 'synthetic-urlscan-key',
    },
    clock: () => FIXED_NOW,
  });

  const ext = await activeShield.inspectExternalSignals({
    targetUrl: 'https://suspect-portal.example.org/reset?token=secret-token',
    targetDomain: 'suspect-portal.example.org',
  });
  expect(ext.realtimeFlags).toEqual(['google_web_risk', 'urlscan_public']);
  expect(ext.advisoryNotice).toMatch(/Google Web Risk/i);
  expect(ext.signals.map((s) => s.code)).toEqual(
    expect.arrayContaining(['GOOGLE_WEB_RISK_THREAT', 'URLSCAN_PUBLIC_MALICIOUS'])
  );

  // Verify cache hit on second call (0 extra network calls)
  const callsBefore = fetchActive.mock.calls.length;
  const wrCached = await activeShield.checkGoogleWebRisk('https://suspect-portal.example.org/reset?token=other');
  const usCached = await activeShield.checkUrlscanPublicDomain('suspect-portal.example.org');
  expect(wrCached.cacheHit).toBe(true);
  expect(wrCached.flagged).toBe(true);
  expect(wrCached.advisoryNotice).toMatch(/Google Web Risk/i);
  expect(usCached.cacheHit).toBe(true);
  expect(usCached.flagged).toBe(true);
  expect(fetchActive.mock.calls.length).toBe(callsBefore);
});
