'use strict';

process.env.NODE_ENV = 'test';
process.env.ENTITY_HMAC_SECRET = 'test-v111a-monthly-automation-hmac-secret-32c';
process.env.JWT_SECRET = 'test-v111a-jwt-secret';
process.env.SELIDIKI_INTERNAL_API_KEY = 'test-v111a-internal-key-secret';

const express = require('express');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const { createKnexInstance } = require('../db/knex');
const repositories = require('../repositories');
const { resetMigrationCache } = require('../db/sqliteMigrations');
const { extractSocialSignalsFromText, classifyScamHint, hashAuthorId } = require('../utils/socialTextExtractor');
const SocialSignalService = require('../services/socialSignalService');
const MonthlyMaintenanceService = require('../services/monthlyMaintenanceService');
const EntityCheckService = require('../services/entityCheckService');
const UniversalSearchService = require('../services/universalSearchService');
const PublicStatsService = require('../services/publicStatsService');
const whatsappReplyService = require('../services/whatsappReplyService');
const { formatEntityReply } = require('../utils/botReplyFormatter');
const { runExtractor } = require('../scripts/runMonthlySocialExtract');
const v1HardenedRoutes = require('../routes/v1Hardened');

describe('SELIDIKI v1.11-A — Monthly 5th Automation, Anti-Fitnah X Extractor & Phone Recency Decay', () => {
  let db;
  let app;
  let globalFetchSpy;
  let adminToken;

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

    adminToken = jwt.sign(
      { uid: 'admin-v111a', role: 'admin', sub: 'admin-v111a' },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );
  });

  beforeEach(async () => {
    await db('social_signal_staging').del();
    await db('monthly_maintenance_runs').del();
    await db('sync_runs').del();
    await db('entities').del();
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

  test('socialTextExtractor extracts valid Indonesian phones & BI-FAST bank accounts while rejecting Rp amounts, dates, resi, non-scam, and official CS', () => {
    const scamPost =
      'Waspada penipuan belanja olshop tiket konser! Pelaku pakai rekening BCA 7310294851, BRI 012345678901234, Bank Mandiri 1400098765432, dan WA 0812-9876-5432 atau +6285712349988. Saya rugi Rp 500.000 tanggal 2026-12-05 resi JNE 123456789012.';

    const extracted = extractSocialSignalsFromText(scamPost, {
      authorId: 'user_x_101',
      seenAt: '2026-05-05T02:00:00.000Z',
    });

    const banks = extracted.filter((s) => s.entity_type === 'bank_account');
    const phones = extracted.filter((s) => s.entity_type === 'phone');

    expect(banks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ bank_code: 'BCA', normalized_value: '7310294851', scam_hint: 'penipuan_belanja' }),
        expect.objectContaining({ bank_code: 'BRI', normalized_value: '012345678901234', scam_hint: 'penipuan_belanja' }),
        expect.objectContaining({ bank_code: 'MANDIRI', normalized_value: '1400098765432', scam_hint: 'penipuan_belanja' }),
      ])
    );
    expect(phones).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ normalized_value: '+6281298765432', scam_hint: 'penipuan_belanja' }),
        expect.objectContaining({ normalized_value: '+6285712349988', scam_hint: 'penipuan_belanja' }),
      ])
    );

    // Must never extract Rp nominal, date, or JNE resi
    const allValues = extracted.map((s) => s.normalized_value);
    expect(allValues).not.toContain('500000');
    expect(allValues).not.toContain('20261205');
    expect(allValues).not.toContain('123456789012');

    // Author ID must be hashed SHA-256 and raw tweet text never attached
    for (const s of extracted) {
      expect(s.author_hash).toMatch(/^[a-f0-9]{64}$/);
      expect(s.author_hash).not.toContain('user_x_101');
      expect(s.text).toBeUndefined();
      expect(s.rawText).toBeUndefined();
    }

    // Reject date-like 8-digit numbers, Rp-prefixed bank text, non-scam posts, news/official CS, and OJK/AstraPay WA
    expect(
      extractSocialSignalsFromText('Penipu transfer BCA sebesar Rp 150000000 tanggal 20261205 resi SPX 081234567890')
    ).toEqual([]);
    expect(
      extractSocialSignalsFromText('Hati-hati penipu rekening BCA 20261205')
    ).toEqual([]);
    expect(
      extractSocialSignalsFromText('Jual beli laptop aman, transfer ke BCA 7310294851 hubungi 081298765432')
    ).toEqual([]);
    expect(
      extractSocialSignalsFromText('Siaran pers edukasi literasi keuangan penipuan: hubungi Kontak OJK 157 WA 081157157157')
    ).toEqual([]);
    expect(
      extractSocialSignalsFromText('Waspada penipu mengatasnamakan CS, cek WA resmi 081157157157 atau 081511500793')
    ).toEqual([]);

    expect(classifyScamHint('ketipu investasi robot trading kripto')).toBe('investasi');
    expect(classifyScamHint('penipuan dc pinjol ilegal')).toBe('pinjol');
    expect(classifyScamHint('hati-hati penipu online')).toBe('lainnya');
  });

  test('anti-fitnah threshold: 1 author spamming 5x or 2 authors stay in staging; 3rd distinct author promotes with neutral copy & zero raw PII', async () => {
    const rawPhone = '081355557777';
    const rawAccount = '8844221199';
    const seenAt = '2026-05-04T10:00:00.000Z';

    // 1. Single author spams 5 times -> must count as 1 unique author only
    const spamSignals = Array.from({ length: 5 }, () => ([
      {
        entity_type: 'phone',
        normalized_value: rawPhone,
        author_hash: hashAuthorId('author-spam-1'),
        scam_hint: 'penipuan_belanja',
        seen_at: seenAt,
      },
      {
        entity_type: 'bank_account',
        normalized_value: rawAccount,
        bank_code: 'BCA',
        author_hash: hashAuthorId('author-spam-1'),
        scam_hint: 'penipuan_belanja',
        seen_at: seenAt,
      },
    ])).flat();

    const firstIngest = await SocialSignalService.ingestSignals({
      signals: spamSignals,
      provider: 'twitterapi_io',
      tweetsScanned: 5,
      nowIso: '2026-05-05T02:00:00.000Z',
    });
    expect(firstIngest.stagedCount).toBe(2); // 1 phone + 1 bank
    expect(firstIngest.promotedCount).toBe(0);

    // Public lookup must remain neutral (BELUM_ADA_LAPORAN)
    const checkAfter1 = await EntityCheckService.checkEntity({ type: 'PHONE', value: rawPhone });
    expect(checkAfter1.risk.score).toBe(0);
    expect(checkAfter1.risk.label).toBe('BELUM_ADA_LAPORAN');

    // 2. Second distinct author -> still below threshold (2 < 3)
    const secondIngest = await SocialSignalService.ingestSignals({
      signals: [
        {
          entity_type: 'phone',
          normalized_value: rawPhone,
          author_hash: hashAuthorId('author-2'),
          scam_hint: 'penipuan_belanja',
          seen_at: seenAt,
        },
        {
          entity_type: 'bank_account',
          normalized_value: rawAccount,
          bank_code: 'BCA',
          author_hash: hashAuthorId('author-2'),
          scam_hint: 'penipuan_belanja',
          seen_at: seenAt,
        },
      ],
      provider: 'twitterapi_io',
      tweetsScanned: 2,
      nowIso: '2026-05-05T02:00:00.000Z',
    });
    expect(secondIngest.stagedCount).toBe(2);
    expect(secondIngest.promotedCount).toBe(0);
    expect(await db('entities').count('* as cnt').first()).toEqual({ cnt: 0 });

    // 3. Third distinct author -> promotes BOTH phone & bank account safely
    const thirdIngest = await SocialSignalService.ingestSignals({
      signals: [
        {
          entity_type: 'phone',
          normalized_value: rawPhone,
          author_hash: hashAuthorId('author-3'),
          scam_hint: 'penipuan_belanja',
          seen_at: seenAt,
        },
        {
          entity_type: 'bank_account',
          normalized_value: rawAccount,
          bank_code: 'BCA',
          author_hash: hashAuthorId('author-3'),
          scam_hint: 'penipuan_belanja',
          seen_at: seenAt,
        },
      ],
      provider: 'twitterapi_io',
      tweetsScanned: 2,
      nowIso: '2026-05-05T02:00:00.000Z',
    });
    expect(thirdIngest.stagedCount).toBe(2);
    expect(thirdIngest.promotedCount).toBe(2);

    // Inspect DB directly: zero raw PII, zero raw usernames, conservative score 30
    const stagingDump = JSON.stringify(await db('social_signal_staging').select('*'));
    const entitiesDump = JSON.stringify(await db('entities').select('*'));
    for (const dump of [stagingDump, entitiesDump]) {
      expect(dump).not.toContain(rawPhone);
      expect(dump).not.toContain('+6281355557777');
      expect(dump).not.toContain(rawAccount);
      expect(dump).not.toContain('author-spam-1');
      expect(dump).not.toContain('author-2');
      expect(dump).not.toContain('author-3');
    }

    // EntityCheckService returns conservative PERLU_DIWASPADAI (score 30) + neutral label + /sanggah
    const checkAfter3 = await EntityCheckService.checkEntity({ type: 'PHONE', value: rawPhone });
    expect(checkAfter3.risk.score).toBe(30);
    expect(checkAfter3.risk.label).toBe('PERLU_DIWASPADAI');
    expect(checkAfter3.entity.source).toBe('social_public_x');
    expect(checkAfter3.risk.displayMessage).toContain(
      'Pernah disebut di beberapa laporan publik media sosial (belum terverifikasi resmi)'
    );
    expect(checkAfter3.actions.disputeUrl).toBe('/sanggah');

    // UniversalSearchService & WhatsApp Bot & Telegram formatter surface neutral copy + /sanggah
    const searchRes = await UniversalSearchService.search({ query: `BCA ${rawAccount}`, localOnly: true });
    expect(searchRes.entity.source).toBe('social_public_x');
    expect(searchRes.risk.score).toBe(30);
    expect(searchRes.risk.displayMessage).toContain(
      'Pernah disebut di beberapa laporan publik media sosial (belum terverifikasi resmi)'
    );
    expect(searchRes.sourceAttribution[0].source).toBe('social_public_x');

    const waReply = await whatsappReplyService.lookup(rawPhone, 'wa-tester');
    expect(waReply).toContain('Pernah disebut di beberapa laporan publik media sosial (belum terverifikasi resmi)');
    expect(waReply).toContain('/sanggah');

    const botReply = formatEntityReply({ checkResult: checkAfter3, channel: 'TELEGRAM' });
    expect(botReply).toContain('Pernah disebut di beberapa laporan publik media sosial (belum terverifikasi resmi)');
    expect(botReply).toContain('/sanggah');
  });

  test('recency decay archives >180d social_public_x phones (preserving recent/verified/bank rows) and prunes >120d unpromoted staging', async () => {
    const stalePhone = '081211112222';
    const freshPhone = '081233334444';
    const staleBank = '5566778899';

    // Promote stale phone & stale bank at T = 2025-10-01 (> 180 days before 2026-05-05)
    const oldDate = '2025-10-01T02:00:00.000Z';
    await SocialSignalService.ingestSignals({
      signals: ['a1', 'a2', 'a3'].flatMap((a) => [
        { entity_type: 'phone', normalized_value: stalePhone, author_hash: hashAuthorId(a), seen_at: oldDate },
        { entity_type: 'bank_account', normalized_value: staleBank, bank_code: 'BRI', author_hash: hashAuthorId(a), seen_at: oldDate },
      ]),
      provider: 'apify',
      nowIso: oldDate,
    });

    // Promote fresh phone at T = 2026-04-20 (< 180 days before 2026-05-05)
    const freshDate = '2026-04-20T02:00:00.000Z';
    await SocialSignalService.ingestSignals({
      signals: ['b1', 'b2', 'b3'].map((a) => ({
        entity_type: 'phone',
        normalized_value: freshPhone,
        author_hash: hashAuthorId(a),
        seen_at: freshDate,
      })),
      provider: 'apify',
      nowIso: freshDate,
    });

    // Stage 1-author old phone (> 120d) & 1-author fresh phone (< 120d)
    await SocialSignalService.ingestSignals({
      signals: [
        { entity_type: 'phone', normalized_value: '081900001111', author_hash: hashAuthorId('old-single'), seen_at: '2025-11-01T00:00:00.000Z' },
        { entity_type: 'phone', normalized_value: '081900002222', author_hash: hashAuthorId('new-single'), seen_at: '2026-04-25T00:00:00.000Z' },
      ],
      provider: 'apify',
      nowIso: '2026-04-25T00:00:00.000Z',
    });

    const maintenance = await MonthlyMaintenanceService.runMonthlyMaintenance({
      dryRun: false,
      syncFeeds: false,
      provider: 'apify',
      now: new Date('2026-05-05T02:00:00.000Z'),
    });

    expect(maintenance.status).toBe('SUCCESS');
    expect(maintenance.phonesDecayed).toBe(1);
    expect(maintenance.stagingPruned).toBe(1);
    expect(maintenance.nextScheduledAt).toBe('2026-06-05T02:00:00.000Z');

    // Decayed phone must now return BELUM_ADA_LAPORAN (risk 0)
    const staleCheck = await EntityCheckService.checkEntity({ type: 'PHONE', value: stalePhone });
    expect(staleCheck.risk.score).toBe(0);
    expect(staleCheck.risk.label).toBe('BELUM_ADA_LAPORAN');

    // Fresh phone & stale bank account remain active (score 30)
    const freshCheck = await EntityCheckService.checkEntity({ type: 'PHONE', value: freshPhone });
    expect(freshCheck.risk.score).toBe(30);
    const bankCheck = await EntityCheckService.checkEntity({ type: 'BANK_ACCOUNT', bankCode: 'BRI', value: staleBank });
    expect(bankCheck.risk.score).toBe(30);

    // Maintenance run persisted in monthly_maintenance_runs
    const runs = await db('monthly_maintenance_runs').select('*');
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      provider: 'apify',
      phones_decayed: 1,
      status: 'SUCCESS',
    });
  });

  test('internal endpoints enforce x-internal-api-key, support dry_run, and /admin/metrics exposes monthlyAutomation card data', async () => {
    // Reject unauthorized requests
    await request(app).post('/api/v1/internal/social-signals/ingest').send({ signals: [] }).expect(401);
    await request(app)
      .post('/api/v1/internal/maintenance/monthly')
      .set('x-internal-api-key', 'wrong-key')
      .send({})
      .expect(401);

    // Dry-run ingest writes nothing
    const dryIngest = await request(app)
      .post('/api/v1/internal/social-signals/ingest')
      .set('x-internal-api-key', process.env.SELIDIKI_INTERNAL_API_KEY)
      .send({
        provider: 'twitterapi_io',
        dry_run: true,
        signals: [
          { entity_type: 'phone', normalized_value: '081277778888', author_hash: hashAuthorId('dry-1') },
        ],
      })
      .expect(200);
    expect(dryIngest.body).toMatchObject({ dryRun: true, acceptedCount: 1, stagedCount: 0, promotedCount: 0 });
    expect(await db('social_signal_staging').count('* as cnt').first()).toEqual({ cnt: 0 });

    // Live ingest (3 distinct authors) -> promoted
    const liveIngest = await request(app)
      .post('/api/v1/internal/social-signals/ingest')
      .set('x-internal-api-key', process.env.SELIDIKI_INTERNAL_API_KEY)
      .send({
        provider: 'twitterapi_io',
        tweets_scanned: 12,
        signals: ['u1', 'u2', 'u3'].map((u) => ({
          entity_type: 'phone',
          normalized_value: '081277778888',
          author_hash: hashAuthorId(u),
          scam_hint: 'investasi',
        })),
      })
      .expect(200);
    expect(liveIngest.body).toMatchObject({ stagedCount: 3, promotedCount: 1 });

    // Dry-run monthly maintenance
    const dryMaint = await request(app)
      .post('/api/v1/internal/maintenance/monthly')
      .set('x-internal-api-key', process.env.SELIDIKI_INTERNAL_API_KEY)
      .send({ dry_run: true, sync_feeds: false })
      .expect(200);
    expect(dryMaint.body).toMatchObject({ dryRun: true, status: 'DRY_RUN' });

    // Real monthly maintenance (sync_feeds: false to guarantee 0 external calls)
    const liveMaint = await request(app)
      .post('/api/v1/internal/maintenance/monthly')
      .set('x-internal-api-key', process.env.SELIDIKI_INTERNAL_API_KEY)
      .send({
        sync_feeds: false,
        provider: 'twitterapi_io',
        tweets_scanned: 12,
        signals_staged: 3,
        entities_promoted: 1,
      })
      .expect(200);
    expect(liveMaint.body).toMatchObject({ status: 'SUCCESS', provider: 'twitterapi_io' });

    // Admin metrics surfaces monthlyAutomation summary
    const metricsRes = await request(app)
      .get('/api/v1/admin/metrics')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(metricsRes.body.monthlyAutomation).toMatchObject({
      scheduleLabel: 'Tanggal 5 tiap bulan · 09:00 WIB (02:00 UTC)',
      lastProvider: 'twitterapi_io',
      providerStatus: 'ACTIVE',
      stagingCandidates: 1,
      promotedActive: 1,
      phonesDecayed: 0,
    });

    // Verify 5th-of-month schedule calculation before vs after 02:00 UTC on the 5th
    expect(MonthlyMaintenanceService.nextScheduledRunIso(new Date('2026-05-03T10:00:00.000Z'))).toBe(
      '2026-05-05T02:00:00.000Z'
    );
    expect(MonthlyMaintenanceService.nextScheduledRunIso(new Date('2026-05-05T02:00:00.000Z'))).toBe(
      '2026-06-05T02:00:00.000Z'
    );
  });

  test('runMonthlySocialExtract gracefully returns SKIPPED when secrets are empty and posts zero raw tweet/username with mocked TwitterAPI.io & Apify', async () => {
    // 1. Both keys unset -> graceful SKIPPED with 0 network calls
    const skipped = await runExtractor({ env: {} });
    expect(skipped).toMatchObject({
      status: 'SKIPPED',
      provider: 'none',
      reason: 'SKIPPED: no social provider secret configured',
      tweetsScanned: 0,
    });
    expect(globalFetchSpy).not.toHaveBeenCalled();

    // 2. Mocked TwitterAPI.io -> filters retweets, hashes author, sends zero raw text/username
    const postedPayloads = [];
    const mockTwitterFetch = jest.fn(async (url, init) => {
      const target = String(url);
      if (target.includes('api.twitterapi.io')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            tweets: [
              {
                id: 't1',
                text: 'RT @someone Hati-hati penipu BCA 1122334455',
                author: { id: 'rt-user-1', userName: 'rt_handle' },
                isRetweet: true,
              },
              {
                id: 't2',
                text: 'Hati-hati penipu belanja online BCA 1122334455 dan WA 081244445555, saya ketipu!',
                author: { id: 'real-author-999', userName: 'korban_rahasia' },
                createdAt: '2026-05-04T08:00:00.000Z',
              },
            ],
            has_next_page: false,
          }),
        };
      }
      if (target.endsWith('/api/v1/internal/social-signals/ingest')) {
        postedPayloads.push({ headers: init.headers, body: JSON.parse(init.body) });
        return {
          ok: true,
          status: 200,
          json: async () => ({ stagedCount: 2, promotedCount: 0, skippedCount: 0 }),
        };
      }
      throw new Error(`Unexpected URL: ${target}`);
    });

    const twitterResult = await runExtractor({
      env: {
        TWITTERAPI_IO_KEY: 'mock-tw-key',
        SELIDIKI_API_URL: 'https://selidiki.example.test',
        SELIDIKI_INTERNAL_API_KEY: 'mock-internal-key',
      },
      fetchImpl: mockTwitterFetch,
      now: new Date('2026-05-05T02:00:00.000Z'),
    });

    expect(twitterResult).toMatchObject({
      status: 'SUCCESS',
      provider: 'twitterapi_io',
      signalsExtracted: 2,
      stagedCount: 2,
    });
    expect(postedPayloads).toHaveLength(1);
    expect(postedPayloads[0].headers['x-internal-api-key']).toBe('mock-internal-key');
    const serializedBody = JSON.stringify(postedPayloads[0].body);
    expect(serializedBody).not.toContain('ketipu');
    expect(serializedBody).not.toContain('korban_rahasia');
    expect(serializedBody).not.toContain('real-author-999');

    // 3. Mocked Apify fallback when TWITTERAPI_IO_KEY is absent
    const mockApifyFetch = jest.fn(async (url) => {
      const target = String(url);
      if (target.includes('api.apify.com')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: 'a1',
              full_text: 'Scammer investasi bodong pakai rekening SeaBank 901234567890!',
              author: { id: 'apify-author-77' },
              createdAt: '2026-05-04T12:00:00.000Z',
            },
          ],
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ stagedCount: 1, promotedCount: 0, skippedCount: 0 }),
      };
    });

    const apifyResult = await runExtractor({
      env: {
        APIFY_TOKEN: 'mock-apify-token',
        SELIDIKI_API_URL: 'https://selidiki.example.test',
        SELIDIKI_INTERNAL_API_KEY: 'mock-internal-key',
      },
      fetchImpl: mockApifyFetch,
      now: new Date('2026-05-05T02:00:00.000Z'),
    });
    expect(apifyResult).toMatchObject({
      status: 'SUCCESS',
      provider: 'apify',
      tweetsScanned: 1,
      signalsExtracted: 1,
      stagedCount: 1,
    });
  });
});
