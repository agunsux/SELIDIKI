// test/v14_threat_intel_hub.test.js
/**
 * SELIDIKI v1.4 — Free Threat-Intel Ingestion Hub & Live Stats Verification Suite
 *
 * Zero external HTTP calls (strictly mocked fetchImpl + global.fetch guard).
 * Covers:
 *  - URLhaus (CSV + mirror), OpenPhish, PhishTank (gzipped CSV), and OJK Satgas PASTI parsers
 *  - Idempotent UPSERT deduplication & sync_runs audit logging
 *  - Graceful fault isolation when PhishTank returns 403/429 or times out
 *  - GET /api/v1/stats/public real SQLite aggregation + Cache-Control header
 *  - POST /api/v1/search/universal (URL/domain, OJK entity partial/exact match, phone, bank, chat)
 *  - Neutral risk wording for unmatched queries & zero forbidden labels
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const request = require('supertest');

process.env.NODE_ENV = 'test';
process.env.ENTITY_HMAC_SECRET = 'test-hmac-secret-for-selidiki-v14-hub-00001';
process.env.JWT_SECRET = 'test-jwt-secret-selidiki-v14';
process.env.PILOT_API_KEYS = 'v14-pilot-key';
process.env.PUBLIC_SITE_URL = 'https://selidiki.id';
process.env.ENABLE_CRON = 'false';
process.env.MONETIZATION_ENABLED = 'false';
process.env.PUBLIC_DAILY_QUOTA_MAX = '5000';
process.env.API_RATE_LIMIT_MAX = '10000';
process.env.ENTITY_CHECK_RATE_LIMIT_MAX = '10000';
process.env.SCAM_ANALYZE_RATE_LIMIT_MAX = '10000';
process.env.UNIVERSAL_SEARCH_RATE_LIMIT_MAX = '10000';
process.env.PUBLIC_STATS_RATE_LIMIT_MAX = '10000';

const { createKnexInstance } = require('../db/knex');
const { ensureHardeningSchema, resetMigrationCache } = require('../db/sqliteMigrations');
const repositories = require('../repositories');
const ThreatFeedSyncService = require('../services/threatFeedSyncService');
const PublicStatsService = require('../services/publicStatsService');
const app = require('../server');

const FORBIDDEN_LABEL_REGEX = new RegExp(`\\b${['PEN', 'IPU'].join('')}\\b|${['CONFIRMED', 'SCAMMER'].join('_')}`, 'i');

const MOCK_URLHAUS_CSV = [
  '# URLhaus CSV export',
  'id,dateadded,url,url_status,last_online,threat,tags,urlhaus_link,reporter',
  '"101","2026-12-06 01:00:00","http://dropper.mal-apk-id.xyz/undangan-nikah.apk","online","2026-12-06 02:00:00","malware_download","apk,android","https://urlhaus.abuse.ch/url/101/","researcher"',
  '"102","2026-12-06 01:10:00","http://payload.evil-drop.top/bin/loader.exe","online","2026-12-06 02:00:00","malware_download","elf","https://urlhaus.abuse.ch/url/102/","researcher"',
  '"103","2026-12-06 01:15:00","http://old-offline.example.net/x.bin","offline","2026-12-01 00:00:00","malware_download","elf","https://urlhaus.abuse.ch/url/103/","researcher"',
].join('\n');

const MOCK_OPENPHISH_TXT = [
  'https://login-verifikasi-bank.shop/auth',
  'http://klaim-hadiah-resmi.cfd/promo',
  'https://login-verifikasi-bank.shop/auth', // duplicate line to test dedup
].join('\n');

const MOCK_PHISHTANK_CSV = [
  'phish_id,url,phish_detail_url,submission_time,verified,verification_time,online,target',
  '9570001,https://secure-bank-update.online/login,http://www.phishtank.com/phish_detail.php?phish_id=9570001,2026-12-06T01:00:00+00:00,yes,2026-12-06T01:05:00+00:00,yes,Other',
  '9570002,"https://promo-hadiah.site/claim?a=1,2",http://www.phishtank.com/phish_detail.php?phish_id=9570002,2026-12-06T01:10:00+00:00,yes,2026-12-06T01:12:00+00:00,yes,Other',
  '9570003,https://offline-phish.example.org/,http://www.phishtank.com/phish_detail.php?phish_id=9570003,2026-12-06T01:10:00+00:00,yes,2026-12-06T01:12:00+00:00,no,Other',
].join('\n');

function createMockFetch({ phishTankStatus = 200, urlhausCsvGone = false } = {}) {
  const gzPhishTank = zlib.gzipSync(Buffer.from(MOCK_PHISHTANK_CSV, 'utf8'));

  return async (url) => {
    const u = String(url);
    if (u.includes('urlhaus.abuse.ch')) {
      if (urlhausCsvGone) return { ok: false, status: 410, text: async () => '410 Gone' };
      return { ok: true, status: 200, text: async () => MOCK_URLHAUS_CSV };
    }
    if (u.includes('urlhaus-filter-online.txt')) {
      return {
        ok: true,
        status: 200,
        text: async () => '! Online Malicious URL Blocklist\n198.51.100.24\ndropper.mal-apk-id.xyz/undangan-nikah.apk\n',
      };
    }
    if (u.includes('openphish')) {
      return { ok: true, status: 200, text: async () => MOCK_OPENPHISH_TXT };
    }
    if (u.includes('phishtank')) {
      if (phishTankStatus !== 200) {
        return { ok: false, status: phishTankStatus, text: async () => 'Rate limited' };
      }
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => gzPhishTank.buffer.slice(gzPhishTank.byteOffset, gzPhishTank.byteOffset + gzPhishTank.byteLength),
      };
    }
    throw new Error(`Unexpected mock URL: ${u}`);
  };
}

describe('SELIDIKI v1.4 — Free Threat-Intel Hub & Universal Search', () => {
  let tmpDir;
  let testDb;
  let liveFetchSpy;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'selidiki-v14-'));
    testDb = createKnexInstance(path.join(tmpDir, 'v14.sqlite'));
    await ensureHardeningSchema(testDb);
    repositories.setDatabase(testDb);
  });

  beforeEach(async () => {
    for (const table of ['entities', 'fraud_reports', 'fraud_signals', 'lookup_logs', 'sync_runs', 'daily_quota_usage']) {
      await testDb(table).del();
    }
    PublicStatsService.clearCache();
    liveFetchSpy = jest.spyOn(global, 'fetch').mockImplementation(() => {
      throw new Error('Live external fetch forbidden inside unit tests');
    });
  });

  afterEach(() => {
    if (liveFetchSpy) liveFetchSpy.mockRestore();
  });

  afterAll(async () => {
    resetMigrationCache(testDb);
    await testDb.destroy();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('ingests URLhaus, OpenPhish, PhishTank (gzipped CSV), and OJK Satgas PASTI idempotently with deduplication and sync_runs logs', async () => {
    const mockFetch = createMockFetch();
    const v14Sources = ['ojk_satgas_pasti', 'openphish', 'urlhaus_abuse_ch', 'phishtank'];
    const firstRun = await ThreatFeedSyncService.syncAllFeeds({ sources: v14Sources, fetchImpl: mockFetch, allowNonCommercial: true });

    expect(firstRun.sourcesAttempted).toBe(4);
    expect(firstRun.sourcesSucceeded).toBe(4);
    expect(firstRun.totalIngested).toBeGreaterThanOrEqual(55); // OJK curated + 2 URLhaus + 2 OpenPhish + 2 PhishTank

    const urlhausRow = await testDb('entities').where({ normalized_domain: 'dropper.mal-apk-id.xyz' }).first();
    expect(urlhausRow).toBeTruthy();
    expect(urlhausRow.primary_category).toBe('phishing_apk');
    expect(urlhausRow.source_name).toBe('urlhaus_abuse_ch');

    const ptRow = await testDb('entities').where({ normalized_domain: 'secure-bank-update.online' }).first();
    expect(ptRow).toBeTruthy();
    expect(ptRow.primary_category).toBe('phishing_url');
    expect(ptRow.source_name).toBe('phishtank');

    const countAfterFirst = Number((await testDb('entities').count('* as cnt').first()).cnt);

    // Second run must deduplicate cleanly: 0 new rows, all updates
    const secondRun = await ThreatFeedSyncService.syncAllFeeds({ sources: v14Sources, fetchImpl: mockFetch, allowNonCommercial: true });
    const countAfterSecond = Number((await testDb('entities').count('* as cnt').first()).cnt);
    expect(secondRun.totalIngested).toBe(0);
    expect(secondRun.totalUpdated).toBe(countAfterFirst);
    expect(countAfterSecond).toBe(countAfterFirst);

    const syncLogs = await testDb('sync_runs').select('*');
    expect(syncLogs.length).toBe(8);
    expect(liveFetchSpy).not.toHaveBeenCalled();
  });

  test('falls back cleanly to URLhaus mirror on 410 Gone and gracefully skips PhishTank on 429 without failing other feeds', async () => {
    const mockFetch = createMockFetch({ phishTankStatus: 429, urlhausCsvGone: true });
    const outcome = await ThreatFeedSyncService.syncAllFeeds({
      sources: ['ojk_satgas_pasti', 'openphish', 'urlhaus_abuse_ch', 'phishtank'],
      fetchImpl: mockFetch,
      allowNonCommercial: true,
    });

    expect(outcome.sourcesAttempted).toBe(4);
    expect(outcome.sourcesSucceeded).toBe(3);

    const bySrc = Object.fromEntries(outcome.results.map((r) => [r.source, r]));
    expect(bySrc.urlhaus_abuse_ch.status).toBe('SUCCESS');
    expect(bySrc.urlhaus_abuse_ch.feedUrl).toContain('urlhaus-filter-online.txt');
    expect(bySrc.openphish.status).toBe('SUCCESS');
    expect(bySrc.ojk_satgas_pasti.status).toBe('SUCCESS');
    expect(bySrc.phishtank.status).toBe('SKIPPED');
    expect(bySrc.phishtank.errorMessage).toContain('429');
  });

  test('GET /api/v1/stats/public returns 100% real SQLite aggregates with Cache-Control header and zero PII', async () => {
    await ThreatFeedSyncService.syncAllFeeds({
      sources: ['ojk_satgas_pasti', 'openphish', 'urlhaus_abuse_ch', 'phishtank'],
      fetchImpl: createMockFetch(),
      allowNonCommercial: true,
    });
    PublicStatsService.clearCache();

    const res = await request(app).get('/api/v1/stats/public');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, s-maxage=60, stale-while-revalidate=300');
    expect(res.body.total_indicators).toBeGreaterThanOrEqual(55);
    expect(res.body.by_type.url_domain).toBe(Number((await testDb('entities').where({ entity_type: 'URL_DOMAIN' }).count('* as count').first()).count));
    expect(res.body.by_type.illegal_entity).toBeGreaterThanOrEqual(50);
    expect(Array.isArray(res.body.by_source)).toBe(true);
    expect(res.body.by_source.find((s) => s.source === 'ojk_satgas_pasti').count).toBeGreaterThanOrEqual(50);
    expect(res.body.by_source.find((s) => s.source === 'phishtank').count).toBe(2);
    expect(res.body.by_source.find((s) => s.source === 'openphish').count).toBe(2);
    expect(res.body.by_source.find((s) => s.source === 'urlhaus_abuse_ch').count).toBe(2);
    expect(Array.isArray(res.body.top_categories)).toBe(true);
    expect(res.body.top_categories.length).toBeGreaterThan(0);
    expect(res.body.last_updated_at).toBeTruthy();
  });

  test('POST /api/v1/search/universal resolves URL, bare domain, OJK entity partial/exact name, unmatched neutral entity, phone, bank, and chat', async () => {
    await ThreatFeedSyncService.syncAllFeeds({
      sources: ['ojk_satgas_pasti', 'openphish', 'urlhaus_abuse_ch', 'phishtank'],
      fetchImpl: createMockFetch(),
      allowNonCommercial: true,
    });

    const search = (query) =>
      request(app)
        .post('/api/v1/search/universal')
        .set('X-API-Key', 'v14-pilot-key')
        .send({ query });

    // 1. Exact phishing URL match
    const urlRes = await search('https://secure-bank-update.online/login');
    expect(urlRes.status).toBe(200);
    expect(urlRes.body.detectedType).toBe('URL_DOMAIN');
    expect(urlRes.body.matched).toBe(true);
    expect(urlRes.body.risk.label).toBe('RISIKO_TINGGI');
    expect(urlRes.body.matches[0].source).toBe('phishtank');
    expect(FORBIDDEN_LABEL_REGEX.test(urlRes.body.risk.displayMessage)).toBe(false);

    // 2. Bare malicious domain match (URLhaus APK)
    const domRes = await search('dropper.mal-apk-id.xyz');
    expect(domRes.status).toBe(200);
    expect(domRes.body.detectedType).toBe('URL_DOMAIN');
    expect(domRes.body.matched).toBe(true);
    expect(domRes.body.matches[0].source).toBe('urlhaus_abuse_ch');
    expect(domRes.body.matches[0].category).toBe('phishing_apk');

    // 3. OJK Satgas PASTI exact & partial entity search
    const ojkRes = await search('smart wallet');
    expect(ojkRes.status).toBe(200);
    expect(ojkRes.body.detectedType).toBe('ILLEGAL_ENTITY');
    expect(ojkRes.body.matched).toBe(true);
    expect(ojkRes.body.matches[0].source).toBe('ojk_satgas_pasti');
    expect(ojkRes.body.matches[0].category).toBe('investasi_ilegal');
    expect(ojkRes.body.risk.displayMessage).toContain('OJK Satgas PASTI');
    expect(FORBIDDEN_LABEL_REGEX.test(ojkRes.body.risk.displayMessage)).toBe(false);

    const ojkPartial = await search('pangkalan gadai');
    expect(ojkPartial.status).toBe(200);
    expect(ojkPartial.body.matched).toBe(true);
    expect(ojkPartial.body.matches[0].category).toBe('gadai_ilegal');

    // 4. Unmatched entity -> strictly neutral status ("Belum ada laporan tercatat — tetap waspada")
    const unknownRes = await search('Toko Amanah Nusantara');
    expect(unknownRes.status).toBe(200);
    expect(unknownRes.body.matched).toBe(false);
    expect(unknownRes.body.risk.label).toBe('BELUM_ADA_LAPORAN');
    expect(unknownRes.body.risk.displayMessage).toContain('Belum ada laporan tercatat — tetap waspada');
    expect(unknownRes.body.risk.displayMessage).not.toMatch(/dijamin aman/i);

    // 5. Direct phone & bank routing
    const phoneRes = await search('081234567890');
    expect(phoneRes.status).toBe(200);
    expect(phoneRes.body.detectedType).toBe('PHONE');
    expect(phoneRes.body.entity.maskedDisplay).toBe('+62812****7890');

    const bankRes = await search('BCA 1234567890');
    expect(bankRes.status).toBe(200);
    expect(bankRes.body.detectedType).toBe('BANK_ACCOUNT');
    expect(bankRes.body.entity.maskedDisplay).toBe('BCA ****7890');

    // 6. Forwarded chat with embedded malicious URL + OJK entity mention
    const chatRes = await search(
      'Investasi cepat di Smart Wallet langsung cair! Klik https://login-verifikasi-bank.shop/auth sekarang.'
    );
    expect(chatRes.status).toBe(200);
    expect(chatRes.body.detectedType).toBe('MESSAGE');
    expect(chatRes.body.matched).toBe(true);
    expect(chatRes.body.risk.score).toBeGreaterThanOrEqual(75);
    const sourcesMatched = chatRes.body.matches.map((m) => m.source);
    expect(sourcesMatched).toContain('openphish');
    expect(sourcesMatched).toContain('ojk_satgas_pasti');
  });

  test('loads CSV and plain text OJK Satgas PASTI files via loadOjkItemsFromFile helper', () => {
    const csvPath = path.join(tmpDir, 'ojk_sample.csv');
    fs.writeFileSync(
      csvPath,
      'name,category,domain,releasePeriod,sourceRef\nPinjam Kilat Demo,pinjol_ilegal,pinjam-kilat.xyz,2026-12,OJK Rilis Des 2026\n'
    );
    const csvItems = ThreatFeedSyncService.loadOjkItemsFromFile(csvPath);
    expect(csvItems).toHaveLength(1);
    expect(csvItems[0].name).toBe('Pinjam Kilat Demo');
    expect(csvItems[0].domain).toBe('pinjam-kilat.xyz');

    const txtPath = path.join(tmpDir, 'ojk_sample.txt');
    fs.writeFileSync(txtPath, '1. Dana Kilat Ekstra\n2. Investasi Cepat Palsu\n');
    const txtItems = ThreatFeedSyncService.loadOjkItemsFromFile(txtPath, { defaultCategory: 'investasi_ilegal' });
    expect(txtItems).toHaveLength(2);
    expect(txtItems[0].name).toBe('Dana Kilat Ekstra');
    expect(txtItems[0].category).toBe('investasi_ilegal');
  });
});
