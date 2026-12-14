'use strict';

process.env.NODE_ENV = 'test';
process.env.ENTITY_HMAC_SECRET = 'test-v111-data-expansion-hmac-secret-32chars';
process.env.JWT_SECRET = 'test-v111-jwt-secret';

const express = require('express');
const request = require('supertest');
const { createKnexInstance } = require('../db/knex');
const repositories = require('../repositories');
const { resetMigrationCache } = require('../db/sqliteMigrations');
const ThreatFeedSyncService = require('../services/threatFeedSyncService');
const VerifiedEntityService = require('../services/verifiedEntityService');
const UniversalSearchService = require('../services/universalSearchService');
const PublicStatsService = require('../services/publicStatsService');
const v1HardenedRoutes = require('../routes/v1Hardened');

describe('SELIDIKI v1.11 — Legal Data Expansion, Whitelist Impersonation & Low-FP Threat Feeds', () => {
  let db;
  let app;
  let globalFetchSpy;

  beforeAll(async () => {
    db = createKnexInstance(':memory:');
    repositories.setDatabase(db);
    await repositories.ensureSchema();

    app = express();
    app.use(express.json());
    app.use('/api/v1', v1HardenedRoutes);
    app.use((err, _req, res, _next) => {
      res.status(err?.statusCode || err?.status || 500).json({
        error: err?.code || 'ERROR',
        message: err?.message || 'Internal error',
      });
    });
  });

  beforeEach(async () => {
    await db('sync_runs').del();
    await db('entities').del();
    await db('verified_entities').del();
    VerifiedEntityService.clearCache();
    PublicStatsService.clearCache();
    globalFetchSpy = jest.spyOn(global, 'fetch').mockImplementation(() => {
      throw new Error('Zero external HTTP calls allowed in unit tests');
    });
  });

  afterEach(() => {
    globalFetchSpy?.mockRestore();
  });

  afterAll(async () => {
    repositories.setDatabase();
    resetMigrationCache(db);
    await db?.destroy();
  });

  test('parseCertPlDomains and parsePhishingArmyDomains deduplicate, prioritize Indonesian domains, and enforce <= 6000 cap', () => {
    const bulkLines = [
      '# header comment',
      '! adblock comment',
      'invalid domain with spaces',
      'dana-kaget-klaim.xyz',
      'dana-kaget-klaim.xyz',
      'bca-verifikasi.my.id',
      ...Array.from({ length: 6500 }, (_, i) => `phish-${String(i).padStart(5, '0')}.example.net`),
    ].join('\n');

    const certParsed = ThreatFeedSyncService.parseCertPlDomains(bulkLines, { maxItems: 9000 });
    expect(certParsed.records).toHaveLength(6000);
    expect(new Set(certParsed.records.map((r) => r.lookupHash)).size).toBe(6000);
    expect(certParsed.records[0].sourceName).toBe('cert_pl_phishing');
    expect(certParsed.records.some((r) => r.normalizedDomain === 'dana-kaget-klaim.xyz')).toBe(true);
    expect(certParsed.records.some((r) => r.normalizedDomain === 'bca-verifikasi.my.id')).toBe(true);

    const armyParsed = ThreatFeedSyncService.parsePhishingArmyDomains(bulkLines, { maxItems: 9000 });
    expect(armyParsed.records).toHaveLength(6000);
    expect(new Set(armyParsed.records.map((r) => r.lookupHash)).size).toBe(6000);
    expect(armyParsed.records[0].sourceName).toBe('phishing_army');
    expect(armyParsed.records.some((r) => r.normalizedDomain === 'dana-kaget-klaim.xyz')).toBe(true);
    // Tail selection reduces overlap with CERT.PL prefix slice on large alphabetical lists
    expect(armyParsed.records.some((r) => r.normalizedDomain === 'phish-06499.example.net')).toBe(true);
    expect(globalFetchSpy).not.toHaveBeenCalled();
  });

  test('syncCertPl and syncPhishingArmy ingest cleanly and gracefully skip failing sources without aborting others', async () => {
    const mockFetch = jest.fn(async (url) => {
      const target = String(url);
      if (target.includes('hole.cert.pl')) {
        return {
          ok: true,
          status: 200,
          text: async () => '# CERT.PL\ncert-hit.v111-test.invalid\ncert-hit.v111-test.invalid\n',
        };
      }
      if (target.includes('phishing.army')) {
        return { ok: false, status: 503, text: async () => 'Service Unavailable' };
      }
      return { ok: false, status: 404, text: async () => 'Not Found' };
    });

    const outcome = await ThreatFeedSyncService.syncAllFeeds({
      sources: ['ojk_satgas_pasti', 'bappebti_illegal', 'cert_pl_phishing', 'phishing_army'],
      fetchImpl: mockFetch,
    });

    expect(outcome.sourcesAttempted).toBe(4);
    expect(outcome.sourcesSucceeded).toBe(3);

    const bySource = Object.fromEntries(outcome.results.map((r) => [r.source, r]));
    expect(bySource.ojk_satgas_pasti.status).toBe('SUCCESS');
    expect(bySource.bappebti_illegal.status).toBe('SUCCESS');
    expect(bySource.cert_pl_phishing.status).toBe('SUCCESS');
    expect(bySource.phishing_army.status).toBe('SKIPPED');
    expect(bySource.phishing_army.errorMessage).toContain('503');

    const certRow = await db('entities').where({ normalized_domain: 'cert-hit.v111-test.invalid' }).first();
    expect(certRow).toMatchObject({
      source_name: 'cert_pl_phishing',
      source_type: 'threat_feed',
      primary_category: 'phishing_url',
    });

    // Lookup finds CERT.PL match with global_threat_intel scope
    const searchRes = await UniversalSearchService.search({
      query: 'https://cert-hit.v111-test.invalid/login',
      localOnly: true,
    });
    expect(searchRes.status).toBe('high_risk');
    expect(searchRes.matches[0]).toMatchObject({
      source: 'cert_pl_phishing',
      sourceLabel: 'CERT.PL Warning List',
      scope: 'global_threat_intel',
    });

    // Also test Phishing Army success path + fallback URL
    const armyFallbackFetch = jest.fn(async (url) => {
      if (String(url).includes('extended')) {
        return { ok: false, status: 429, text: async () => 'Rate limited' };
      }
      return {
        ok: true,
        status: 200,
        text: async () => '# Phishing Army\narmy-hit.v111-test.invalid\n',
      };
    });
    const armyRes = await ThreatFeedSyncService.syncPhishingArmy({ fetchImpl: armyFallbackFetch });
    expect(armyRes.status).toBe('SUCCESS');
    expect(armyRes.recordsIngested).toBe(1);
    const armyLookup = await UniversalSearchService.search({
      query: 'army-hit.v111-test.invalid',
      localOnly: true,
    });
    expect(armyLookup.status).toBe('high_risk');
    expect(armyLookup.matches[0].sourceLabel).toBe('Phishing Army');
    expect(globalFetchSpy).not.toHaveBeenCalled();
  });

  test('seeds ewallet_bi and sekuritas_ojk whitelists, detects impersonation, and updates stats/public contract', async () => {
    const seeded = await VerifiedEntityService.seed();
    expect(seeded).toBe(267);

    // 1. Query /api/v1/public/verified-entities for ewallet_bi & sekuritas_ojk
    const ewallets = await request(app)
      .get('/api/v1/public/verified-entities?category=ewallet_bi')
      .expect(200);
    expect(ewallets.body.scope).toBe('regulatory_whitelist');
    expect(ewallets.body.total).toBe(16);
    const dana = ewallets.body.items.find((item) => item.name === 'DANA');
    expect(dana).toMatchObject({
      name: 'DANA',
      legal_entity_name: 'PT Espay Debit Indonesia Koe',
      regulator: 'BI',
      official_domains: ['dana.id'],
    });
    expect(Array.isArray(dana.official_cs)).toBe(true);
    expect(dana.official_cs.length).toBeGreaterThan(0);

    const sekuritas = await request(app)
      .get('/api/v1/public/verified-entities?category=sekuritas_ojk')
      .expect(200);
    expect(sekuritas.body.total).toBe(25);
    const stockbit = sekuritas.body.items.find((item) => item.name === 'Stockbit Sekuritas');
    expect(stockbit).toMatchObject({
      legal_entity_name: 'PT Stockbit Sekuritas Digital',
      regulator: 'OJK',
      official_domains: ['stockbit.com'],
    });

    // 2. Official domains resolve to verified_legal
    for (const legit of [
      'https://dana.id',
      'https://www.gopay.co.id',
      'https://ovo.id',
      'https://stockbit.com',
      'https://www.ajaib.co.id',
      'https://www.mandirisekuritas.co.id',
    ]) {
      const res = await UniversalSearchService.search({ query: legit, localOnly: true });
      expect(res.status).toBe('verified_legal');
    }

    // 3. Fake CS / investment cloning domains trigger BRAND_IMPERSONATION
    for (const [fakeDomain, expectedBrand] of [
      ['dana-kaget-klaim.xyz', 'DANA'],
      ['cs-gopay-resmi.top', 'GoPay'],
      ['cs-ovo-resmi.top', 'OVO'],
      ['stockbit-saham-vip.top', 'Stockbit Sekuritas'],
      ['ajaib-profit-grup.xyz', 'Ajaib Sekuritas'],
      ['grup-mandiri-sekuritas-vip.xyz', 'Mandiri Sekuritas'],
    ]) {
      const res = await UniversalSearchService.search({ query: fakeDomain, localOnly: true });
      expect(res.status).toBe('high_risk');
      expect(res.impersonation).toBeDefined();
      expect(res.impersonation.entity.name).toBe(expectedBrand);
      expect(res.signals.some((s) => s.code === 'BRAND_IMPERSONATION')).toBe(true);
    }

    // 4. Unrelated domain with substring "ovo" does NOT trigger false-positive impersonation
    const unrelated = await UniversalSearchService.search({
      query: 'https://provost-login.example.net',
      localOnly: true,
    });
    expect(unrelated.status).toBe('unreported');
    expect(unrelated.impersonation).toBeUndefined();

    // 5. Expanded OJK Satgas PASTI & Bappebti sync and GET /api/v1/stats/public contract
    await ThreatFeedSyncService.syncOjkSatgasPasti();
    await ThreatFeedSyncService.syncV18Source('bappebti_illegal', global.fetch);
    const ojkNew = await UniversalSearchService.search({ query: 'KSP Naveed Artha Mulia', localOnly: true });
    expect(ojkNew.status).toBe('confirmed_illegal');
    const bappebtiNew = await UniversalSearchService.search({ query: 'https://exnova.org/id', localOnly: true });
    expect(bappebtiNew.status).toBe('confirmed_illegal');

    PublicStatsService.clearCache();
    const statsRes = await request(app).get('/api/v1/stats/public').expect(200);
    expect(statsRes.body.verified_whitelist).toEqual({
      pindar_ojk: 94,
      crypto_ojk: 28,
      bank_id: 104,
      ewallet_bi: 16,
      sekuritas_ojk: 25,
    });
    expect(statsRes.body.verified_whitelist_total).toBe(267);
    expect(statsRes.body.by_source.some((s) => s.source === 'cert_pl_phishing' && s.scope === 'global_threat_intel')).toBe(true);
    expect(statsRes.body.by_source.some((s) => s.source === 'phishing_army' && s.scope === 'global_threat_intel')).toBe(true);
    expect(statsRes.body.by_scope.indonesia_local.ojk_satgas_pasti).toBeGreaterThanOrEqual(190);
    expect(statsRes.body.by_scope.indonesia_local.bappebti_illegal).toBeGreaterThanOrEqual(128);
    expect(globalFetchSpy).not.toHaveBeenCalled();
  });

  test('upgrades pre-v1.11 verified_entities table with legacy 3-category CHECK constraint without losing rows', async () => {
    const legacyDb = createKnexInstance(':memory:');
    try {
      await legacyDb.raw(`CREATE TABLE verified_entities (
        id TEXT PRIMARY KEY NOT NULL, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
        normalized_name TEXT NOT NULL, legal_entity_name TEXT NOT NULL,
        category TEXT NOT NULL CHECK (category IN ('pindar_ojk','crypto_ojk','bank_id')),
        regulator TEXT NOT NULL, license_number TEXT, entity_type TEXT NOT NULL,
        bank_code TEXT, bank_abbreviation TEXT, bank_bic TEXT, official_domains_json TEXT NOT NULL,
        aliases_json TEXT NOT NULL, verified_as_of TEXT NOT NULL, source_reference TEXT NOT NULL,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      )`);
      const now = new Date().toISOString();
      await legacyDb('verified_entities').insert({
        id: 'bank-id-bca',
        slug: 'bank-id-bca',
        name: 'BCA',
        normalized_name: 'bca',
        legal_entity_name: 'PT Bank Central Asia Tbk',
        category: 'bank_id',
        regulator: 'BI/OJK',
        license_number: null,
        entity_type: 'Bank Umum',
        bank_code: '014',
        bank_abbreviation: 'BCA',
        bank_bic: 'CENAIDJA',
        official_domains_json: '["bca.co.id"]',
        aliases_json: '[]',
        verified_as_of: '2026-09-24',
        source_reference: 'https://www.bi.go.id/',
        created_at: now,
        updated_at: now,
      });

      const ensureRegulatorySchema = require('../db/regulatorySchema');
      await ensureRegulatorySchema(legacyDb, { readOnly: false });

      // Existing row preserved + ewallet_bi insert succeeds
      const kept = await legacyDb('verified_entities').where({ id: 'bank-id-bca' }).first();
      expect(kept).toMatchObject({ name: 'BCA', official_cs_json: '[]' });

      await legacyDb('verified_entities').insert({
        id: 'ewallet-bi-dana',
        slug: 'ewallet-bi-dana',
        name: 'DANA',
        normalized_name: 'dana',
        legal_entity_name: 'PT Espay Debit Indonesia Koe',
        category: 'ewallet_bi',
        regulator: 'BI',
        license_number: 'PJP Berizin Bank Indonesia',
        entity_type: 'PJP Uang Elektronik / E-Wallet',
        bank_code: null,
        bank_abbreviation: null,
        bank_bic: null,
        official_domains_json: '["dana.id"]',
        aliases_json: '[]',
        official_cs_json: '["Call Center 1500445"]',
        verified_as_of: '2026-12-14',
        source_reference: 'https://www.bi.go.id/',
        created_at: now,
        updated_at: now,
      });
      expect(await legacyDb('verified_entities').where({ category: 'ewallet_bi' })).toHaveLength(1);
    } finally {
      await legacyDb.destroy();
    }
  });
});
