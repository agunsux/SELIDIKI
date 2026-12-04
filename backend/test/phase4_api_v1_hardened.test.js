// test/phase4_api_v1_hardened.test.js
/**
 * Phase 4 Verification Tests — API v1 Contract, Bank Validation Provider & Hardening
 *
 * Covers:
 *  - POST /api/v1/entity/check (mandatory exact response shape, JWT & Pilot API Key auth, 400/401, non-definitive labels)
 *  - Bank Validation Provider (zero paid calls in tests, cache deduplication with mock provider)
 *  - POST /api/v1/scam/analyze (phishing, OTP/PIN, fake prize, .APK, non-escrow DP/COD refusal + entity extraction)
 *  - POST /api/v1/reports (PENDING creation, 409 dedup, 401/400/422)
 *  - PATCH /api/v1/admin/reports/:id (Admin Role JWT 403/200, atomic accumulation, audit trail)
 *  - POST /api/v1/disputes & PATCH /api/v1/admin/disputes/:id (OPEN -> RESOLVED_CLEARED negative reset)
 *  - GET /api/v1/merchants/:slug (masked official channels, CLEAN status, 404/400)
 *  - Rate limiting (429) & malformed JSON handling (400)
 */

const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../server');
const knexFactory = require('../db/knex');
const repositories = require('../repositories');
const ProviderRegistry = require('../providers/ProviderRegistry');
const BankValidationService = require('../services/bankValidationService');
const MerchantService = require('../services/merchantService');
const EntityNormalizer = require('../utils/entityNormalizer');

const JWT_SECRET = process.env.JWT_SECRET || 'selidiki_secret_key_change_in_production';

describe('Phase 4 — Hardened API v1 Contract, Bank Provider & E2E Flow', () => {
  let testDb;
  let userToken;
  let secondUserToken;
  let adminToken;
  const pilotKey = 'selidiki-pilot-test-key-2026';

  beforeAll(() => {
    process.env.ENTITY_HMAC_SECRET = 'test-hmac-secret-phase4';
    process.env.PILOT_API_KEYS = pilotKey;
    userToken = jwt.sign({ uid: 'u-normal-1', phoneHash: 'ph-1', role: 'user' }, JWT_SECRET);
    secondUserToken = jwt.sign({ uid: 'u-normal-2', phoneHash: 'ph-2', role: 'user' }, JWT_SECRET);
    adminToken = jwt.sign({ uid: 'u-admin-1', phoneHash: 'ph-admin', role: 'admin' }, JWT_SECRET);
  });

  beforeEach(async () => {
    testDb = knexFactory.createKnexInstance(':memory:');
    repositories.setDatabase(testDb);
    await repositories.ensureSchema();
  });

  afterEach(async () => {
    await new Promise((resolve) => setImmediate(resolve));
    repositories.setDatabase(null);
    await testDb.destroy();
  });

  afterAll(async () => {
    await knexFactory.destroy().catch(() => {});
  });

  describe('Stage B admin queues and pilot merchants', () => {
    const merchant = {
      slug: ' Toko-Demo ', businessName: 'Toko Demo', category: 'Elektronik', city: 'Bandung',
      officialPhone: '+6281100000025', officialBankCode: 'bca', officialBankAccount: '0000000025',
      verificationLevel: 'PILOT',
    };
    const asAdmin = req => req.set('Authorization', `Bearer ${adminToken}`);

    test('minted short-lived founder token passes admin report queue auth', async () => {
      const mintAdminToken = require('../scripts/mintAdminToken');
      const token = mintAdminToken({ sub: 'admin-founder', expires: '12h' }, { JWT_SECRET });
      const claims = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
      expect(claims).toMatchObject({ sub: 'admin-founder', uid: 'admin-founder', role: 'admin' });
      expect(claims.exp - claims.iat).toBe(43_200);
      expect(() => mintAdminToken(undefined, {})).toThrow('JWT_SECRET must be set');
      expect(() => mintAdminToken({ expires: '13h' }, { JWT_SECRET })).toThrow('Invalid --expires');
      const res = await request(app).get('/api/v1/admin/reports').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ reports: [] });
    });

    test.each([
      ['get', '/api/v1/admin/reports'],
      ['get', '/api/v1/admin/disputes'],
      ['post', '/api/v1/admin/merchants'],
    ])('%s %s requires an admin JWT', async (method, url) => {
      expect((await request(app)[method](url)).status).toBe(401);
      expect((await request(app)[method](url).set('X-API-Key', pilotKey)).status).toBe(401);
      expect((await request(app)[method](url).set('Authorization', `Bearer ${userToken}`)).status).toBe(403);
    });

    test('reports queue filters status and limit with masked entities and evidence metadata', async () => {
      const fields = { type: 'PHONE', value: merchant.officialPhone, category: 'apk_malware', province: 'Banten', evidenceMetadata: { kind: 'screenshot' } };
      const submit = token => request(app).post('/api/v1/reports').set('Authorization', `Bearer ${token}`).send(fields);
      const [older, newer] = [await submit(userToken), await submit(secondUserToken)];
      expect([older.status, newer.status]).toEqual([201, 201]);
      let response = await asAdmin(request(app).get('/api/v1/admin/reports?status=PENDING&limit=1'));
      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('private, no-store, max-age=0');
      expect(response.body.reports).toEqual([expect.objectContaining({
        id: newer.body.reportId,
        entity: expect.objectContaining({ maskedDisplay: newer.body.entity.maskedDisplay }),
        category: fields.category, province: fields.province, evidenceMetadata: fields.evidenceMetadata,
        created_at: newer.body.submittedAt,
      })]);
      expect(response.text).not.toContain(merchant.officialPhone);
      expect(response.text).not.toMatch(/reporterId|targetHash/);
      expect((await asAdmin(request(app).get('/api/v1/admin/reports?limit=101'))).status).toBe(400);
      response = await asAdmin(request(app).get('/api/v1/admin/reports?status=APPROVED'));
      expect(response.body.reports).toEqual([]);
    });

    test('dispute queue includes reason, masked entity and evidence reference without claimant data', async () => {
      const fields = { type: 'PHONE', value: merchant.officialPhone, claimantContact: 'claimant@example.invalid', reason: 'Nomor tersebut baru saya gunakan.', evidenceRef: 'object:test-proof' };
      const submitted = await request(app).post('/api/v1/disputes').send(fields);
      expect(submitted.status).toBe(201);
      const queue = async status => asAdmin(request(app).get(`/api/v1/admin/disputes?status=${status}&limit=50`));
      const open = await queue('OPEN');
      expect(open.status).toBe(200);
      expect(open.body.disputes).toEqual([expect.objectContaining({
        id: submitted.body.disputeId, status: 'OPEN', reason: fields.reason, evidence_ref: fields.evidenceRef,
        entity: expect.objectContaining({ maskedDisplay: submitted.body.entity.maskedDisplay }),
      })]);
      expect(open.text).not.toMatch(/claimant|contactHash/i);
      expect((await asAdmin(request(app).patch(`/api/v1/admin/disputes/${submitted.body.disputeId}`)).send({ status: 'UNDER_REVIEW' })).status).toBe(200);
      expect((await queue('OPEN')).body.disputes).toEqual([]);
      expect((await queue('UNDER_REVIEW')).body.disputes[0].id).toBe(submitted.body.disputeId);
      expect((await queue('UNKNOWN')).status).toBe(400);
    });

    test('creates then updates the same normalized merchant, returning only masked channels', async () => {
      const upsert = data => asAdmin(request(app).post('/api/v1/admin/merchants')).send(data);
      const created = await upsert(merchant);
      expect(created.status).toBe(201);
      expect(created.body.merchant).toMatchObject({
        slug: 'toko-demo', businessName: merchant.businessName, city: 'Bandung', verificationLevel: 'PILOT',
        officialBankCode: 'BCA', trustBadge: 'VERIFIED_MERCHANT', officialBankAccountMasked: 'BCA ****0025',
      });
      expect(created.text).not.toContain(merchant.officialPhone);
      expect(created.text).not.toContain(merchant.officialBankAccount);
      expect(created.text).not.toMatch(/Hash/);
      const updated = await upsert({ ...merchant, city: 'Bogor' });
      expect(updated.status).toBe(200);
      expect(updated.body.merchant).toMatchObject({ id: created.body.merchant.id, verifiedAt: created.body.merchant.verifiedAt, city: 'Bogor' });
      expect((await repositories.merchantRepo.findBySlug('toko-demo')).city).toBe('Bogor');
      expect((await upsert({ ...merchant, officialBankAccount: 'bad' })).status).toBe(400);
    });
  });

  test('Stage B demo seed is idempotent even after moderation and never sets risk directly', async () => {
    const seed = require('../scripts/seedInitialData');
    expect(await seed()).toEqual({ cases: 25, inserted: 50, skipped: 0 });
    const reports = await testDb('fraud_reports').select('*');
    expect(reports).toHaveLength(50);
    expect(reports.every(report => report.status === 'PENDING')).toBe(true);
    expect(await testDb('entities').whereNot('risk_score', 0)).toHaveLength(0);
    await testDb('fraud_reports').where({ id: reports[0].id }).update({ status: 'REJECTED' });
    expect(await seed()).toEqual({ cases: 25, inserted: 0, skipped: 50 });
    expect(await testDb('fraud_reports')).toHaveLength(50);
  });

  test.each([['test', 'dummy-canonical-key'], ['production', '']])('Stage B bank adapter makes zero fetches in %s with protected configuration', async (nodeEnv, key) => {
    const Adapter = require('../providers/adapters/BankAccountValidationAdapter');
    const savedEnv = process.env;
    const fetch = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('unexpected live provider attempt'));
    process.env = { ...savedEnv, NODE_ENV: nodeEnv, BANK_VALIDATION_API_KEY: key, APICOID_API_KEY: 'dummy-legacy-key' };
    try {
      expect(await new Adapter({ apiKey: 'dummy-explicit-key' }).lookup({ bankCode: 'BCA', accountNumber: '0000000025' }))
        .toMatchObject({ nameValidated: false, fallback: true });
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      process.env = savedEnv;
      fetch.mockRestore();
    }
  });

  describe('POST /api/v1/entity/check — Contract, Auth & Non-Definitive Labels', () => {
    test('rejects unauthenticated requests with 401 and invalid API key with 401', async () => {
      const r1 = await request(app)
        .post('/api/v1/entity/check')
        .send({ type: 'PHONE', value: '08123456789' });
      expect(r1.status).toBe(401);

      const r2 = await request(app)
        .post('/api/v1/entity/check')
        .set('X-API-Key', 'wrong-key')
        .send({ type: 'PHONE', value: '08123456789' });
      expect(r2.status).toBe(401);
    });

    test('returns 400 on malformed phone/bank input (never raw 500)', async () => {
      const r1 = await request(app)
        .post('/api/v1/entity/check')
        .set('X-API-Key', pilotKey)
        .send({ type: 'PHONE', value: '123-not-a-phone' });
      expect(r1.status).toBe(400);

      const r2 = await request(app)
        .post('/api/v1/entity/check')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ type: 'BANK_ACCOUNT', value: '12345' });
      expect(r2.status).toBe(400);
    });

    test('returns exact mandatory response shape with Pilot API Key and zero paid bank calls in test mode', async () => {
      const res = await request(app)
        .post('/api/v1/entity/check')
        .set('X-API-Key', pilotKey)
        .send({ type: 'BANK_ACCOUNT', value: 'bca 1234-5678-90' });

      expect(res.status).toBe(200);
      const body = res.body;

      // Exact mandatory fields
      expect(typeof body.queryId).toBe('string');
      expect(body.entity).toEqual({
        type: 'BANK_ACCOUNT',
        bankCode: 'BCA',
        maskedDisplay: 'BCA ****7890',
        accountHolderName: null,
        nameValidated: false,
      });
      expect(body.risk.score).toBe(0);
      expect(body.risk.label).toBe('BELUM_ADA_LAPORAN');
      expect(typeof body.risk.displayMessage).toBe('string');
      expect(body.risk.displayMessage.toUpperCase()).not.toContain('PENIPU');
      expect(body.risk.displayMessage.toUpperCase()).not.toContain('CONFIRMED_SCAMMER');
      expect(body.risk.breakdown).toEqual({ base: 0, content: 0, reports: 0, velocity: 0 });
      expect(body.velocity).toEqual({
        reportsLast24h: 0,
        reportsLast1h: 0,
        score: 0,
        level: 'NORMAL',
        trend: 'STABLE',
        isAnomalous: false,
      });
      expect(body.confidence).toEqual({
        score: 0,
        level: 'NONE',
        factors: {
          approvedReports: 0,
          uniqueReporters: 0,
          uniqueProvinces: 0,
          botPenaltyApplied: false,
        },
      });
      expect(body.disputeStatus).toBe('NONE');
      expect(new Date(body.dataFreshness).toISOString()).toBe(body.dataFreshness);
      expect(body.actions).toEqual({
        canReport: true,
        disputeUrl: '/sanggah',
      });
    });

    test('caches bank validation provider responses to prevent duplicate paid hits', async () => {
      const mockLookup = jest.fn(async ({ bankCode, accountNumber }) => ({
        accountHolderName: 'BUDI SANTOSO',
        nameValidated: true,
        providerId: 'mock_bank_provider',
        fallback: false,
      }));

      // Register high-priority mock provider in ProviderRegistry
      ProviderRegistry.register({
        id: 'mock_bank_provider',
        version: '1.0.0',
        category: BankValidationService.CATEGORY,
        capabilities: [BankValidationService.CAPABILITY],
        priority: 999,
        enabled: true,
        adapter: { lookup: mockLookup },
      });

      const norm = EntityNormalizer.normalizeBankAccount('BCA:7777888890');
      await BankValidationService.invalidateCache(norm.lookupHash);

      try {
        // First lookup: hits provider once and caches result
        const r1 = await request(app)
          .post('/api/v1/entity/check')
          .set('Authorization', `Bearer ${userToken}`)
          .send({ type: 'BANK_ACCOUNT', value: 'BCA:7777888890' });

        expect(r1.status).toBe(200);
        expect(r1.body.entity.accountHolderName).toBe('BUDI SANTOSO');
        expect(r1.body.entity.nameValidated).toBe(true);
        expect(mockLookup).toHaveBeenCalledTimes(1);

        // Second lookup for same account in different raw format: MUST hit cache, NOT provider!
        const r2 = await request(app)
          .post('/api/v1/entity/check')
          .set('Authorization', `Bearer ${userToken}`)
          .send({ type: 'BANK_ACCOUNT', value: 'bca 7777-8888-90' });

        expect(r2.status).toBe(200);
        expect(r2.body.entity.accountHolderName).toBe('BUDI SANTOSO');
        expect(r2.body.entity.nameValidated).toBe(true);
        expect(mockLookup).toHaveBeenCalledTimes(1);
      } finally {
        ProviderRegistry.setEnabled('mock_bank_provider', false);
        await BankValidationService.invalidateCache(norm.lookupHash);
      }
    });
  });

  describe('POST /api/v1/scam/analyze — Indonesian Scam Intelligence & Extraction', () => {
    test('detects a percentage deposit at the end of a message', async () => {
      const res = await request(app).post('/api/v1/scam/analyze')
        .set('X-API-Key', pilotKey).send({ text: 'Pembayaran DP 50%' });
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('private, no-store, max-age=0');
      expect(res.body.signals.map(s => s.code)).toContain('NON_ESCROW_DP_PRESSURE_COD_REFUSAL');
    });

    test('detects phishing, OTP, fake prize, .APK invite, DP pressure / COD refusal & extracts entities', async () => {
      const scamText =
        'Selamat anda menang hadiah uang tunai 10 juta! Segera klik link berikut http://bit.ly/klaim-bri-2026 ' +
        'dan install undangan digital resi.apk lalu kirim kode OTP anda. ' +
        'Untuk pengiriman barang wajib DP dulu, tidak bisa COD, transfer langsung ke BCA 1234-5678-90 ' +
        'atau hubungi WA 0812-9999-8888.';

      const res = await request(app)
        .post('/api/v1/scam/analyze')
        .set('X-API-Key', pilotKey)
        .send({ text: scamText, source: 'whatsapp' });

      expect(res.status).toBe(200);
      expect(res.body.risk.score).toBeGreaterThanOrEqual(70);
      expect(res.body.risk.label).toBe('RISIKO_TINGGI');
      expect(res.body.risk.displayMessage.toUpperCase()).not.toContain('PENIPU');

      const codes = res.body.signals.map((s) => s.code);
      expect(codes).toContain('PHISHING_LINK');
      expect(codes).toContain('OTP_PIN_REQUEST');
      expect(codes).toContain('FAKE_PRIZE');
      expect(codes).toContain('APK_MALWARE_LURE');
      expect(codes).toContain('NON_ESCROW_DP_PRESSURE_COD_REFUSAL');

      // Extracted entities must include masked BCA account and masked Indonesian phone
      const maskedList = res.body.extractedEntities.map((e) => e.maskedDisplay);
      expect(maskedList).toContain('BCA ****7890');
      expect(maskedList).toContain('+62812****8888');
    });

    test('returns 400 for empty text and 422 for oversized text', async () => {
      const r1 = await request(app)
        .post('/api/v1/scam/analyze')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ text: '   ' });
      expect(r1.status).toBe(400);

      const r2 = await request(app)
        .post('/api/v1/scam/analyze')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ text: 'a'.repeat(10001) });
      expect(r2.status).toBe(422);
    });
  });

  describe('End-to-End Report -> Moderation -> Lookup -> Dispute -> Clearance Lifecycle', () => {
    test('enforces PENDING isolation, 409 dedup, 403 non-admin, atomic APPROVED score, and dispute lifecycle', async () => {
      // 1. User submits report -> 201 PENDING
      const repRes = await request(app)
        .post('/api/v1/reports')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          entityType: 'PHONE',
          value: '0819-8888-7777',
          category: 'dp_scam',
          description: 'Meminta transfer DP duluan dan menolak rekber.',
          province: 'DKI Jakarta',
        });

      expect(repRes.status).toBe(201);
      expect(repRes.body.status).toBe('PENDING');
      const reportId = repRes.body.reportId;

      // 2. Duplicate report by same user -> 409
      const dupRes = await request(app)
        .post('/api/v1/reports')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          entityType: 'PHONE',
          value: '+6281988887777',
          category: 'dp_scam',
          description: 'Spam ulang',
        });
      expect(dupRes.status).toBe(409);

      // 3. Entity check while PENDING: reports breakdown MUST still be 0 (not inflated by unmoderated report)
      const checkPending = await request(app)
        .post('/api/v1/entity/check')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ type: 'PHONE', value: '081988887777' });
      expect(checkPending.status).toBe(200);
      expect(checkPending.body.risk.breakdown.reports).toBe(0);
      expect(checkPending.body.confidence.factors.approvedReports).toBe(0);

      // 4. Non-admin user tries to approve -> 403 Forbidden
      const forbiddenMod = await request(app)
        .patch(`/api/v1/admin/reports/${reportId}`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ status: 'APPROVED', scoreDelta: 45 });
      expect(forbiddenMod.status).toBe(403);

      // 5. Admin approves report -> 200, atomic risk accumulation (+45)
      const adminMod1 = await request(app)
        .patch(`/api/v1/admin/reports/${reportId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'APPROVED', note: 'Bukti valid', scoreDelta: 45 });
      expect(adminMod1.status).toBe(200);
      expect(adminMod1.body.scoreUpdate.previousScore).toBe(0);
      expect(adminMod1.body.scoreUpdate.newScore).toBe(45);

      // 6. Second user submits & admin approves with +10 -> 45 -> 55 cumulative!
      const rep2Res = await request(app)
        .post('/api/v1/reports')
        .set('Authorization', `Bearer ${secondUserToken}`)
        .send({
          entityType: 'PHONE',
          value: '081988887777',
          category: 'dp_scam',
          description: 'Korban kedua dari Bandung',
          province: 'Jawa Barat',
        });
      expect(rep2Res.status).toBe(201);

      const adminMod2 = await request(app)
        .patch(`/api/v1/admin/reports/${rep2Res.body.reportId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'APPROVED', note: 'Terverifikasi', scoreDelta: 10 });
      expect(adminMod2.status).toBe(200);
      expect(adminMod2.body.scoreUpdate.previousScore).toBe(45);
      expect(adminMod2.body.scoreUpdate.newScore).toBe(55);

      // 7. Public submits dispute -> surfaces disputeStatus = 'OPEN' on entity check
      const dispRes = await request(app)
        .post('/api/v1/disputes')
        .send({
          entityType: 'PHONE',
          value: '081988887777',
          claimantContact: 'owner@merchant.id',
          reason: 'Kami mengajukan sanggahan dengan dokumen legalitas usaha resmi.',
        });
      expect(dispRes.status).toBe(201);
      expect(dispRes.body.status).toBe('OPEN');

      const checkDisputed = await request(app)
        .post('/api/v1/entity/check')
        .set('X-API-Key', pilotKey)
        .send({ type: 'PHONE', value: '081988887777' });
      expect(checkDisputed.status).toBe(200);
      expect(checkDisputed.body.risk.breakdown.reports).toBe(55);
      expect(checkDisputed.body.risk.score).toBe(60); // 55 reports + 5 elevated velocity (2 reports in 24h)
      expect(checkDisputed.body.risk.label).toBe('INDIKASI_RISIKO');
      expect(checkDisputed.body.disputeStatus).toBe('OPEN');
      expect(checkDisputed.body.confidence.factors.approvedReports).toBe(2);
      expect(checkDisputed.body.confidence.factors.uniqueProvinces).toBe(2);

      // 8. Admin resolves dispute as RESOLVED_CLEARED -> score resets (-55) in history
      const clearRes = await request(app)
        .patch(`/api/v1/admin/disputes/${dispRes.body.disputeId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: 'RESOLVED_CLEARED',
          adminNote: 'Verifikasi identitas usaha valid, skor dibersihkan',
        });
      expect(clearRes.status).toBe(200);
      expect(clearRes.body.scoreUpdate.previousScore).toBe(55);
      expect(clearRes.body.scoreUpdate.delta).toBe(-55);
      expect(clearRes.body.scoreUpdate.newScore).toBe(0);

      const checkCleared = await request(app)
        .post('/api/v1/entity/check')
        .set('X-API-Key', pilotKey)
        .send({ type: 'PHONE', value: '081988887777' });
      expect(checkCleared.status).toBe(200);
      expect(checkCleared.body.risk.breakdown.reports).toBe(0);
      expect(checkCleared.body.disputeStatus).toBe('RESOLVED_CLEARED');
    });
  });

  describe('GET /api/v1/merchants/:slug — Verified Merchant Trust-Badge', () => {
    test('returns masked official phone/bank and CLEAN status; 404 for unknown; 400 for invalid slug', async () => {
      await MerchantService.registerVerifiedMerchant({
        slug: 'toko-nusantara-resmi',
        name: 'Toko Nusantara Resmi',
        category: 'Elektronik',
        officialPhone: '081122334455',
        officialBankCode: 'BCA',
        officialAccountNumber: '1234567890',
      });

      const okRes = await request(app).get('/api/v1/merchants/toko-nusantara-resmi');
      expect(okRes.status).toBe(200);
      expect(okRes.body).toMatchObject({
        slug: 'toko-nusantara-resmi',
        name: 'Toko Nusantara Resmi',
        verified: true,
        trustBadge: 'VERIFIED_MERCHANT',
        status: 'CLEAN',
        officialChannels: {
          phoneMasked: '+62811****4455',
          bankCode: 'BCA',
          accountMasked: 'BCA ****7890',
        },
        risk: {
          score: 0,
          label: 'BELUM_ADA_LAPORAN',
        },
      });

      const notFoundRes = await request(app).get('/api/v1/merchants/tidak-ada-slug');
      expect(notFoundRes.status).toBe(404);

      const badSlugRes = await request(app).get('/api/v1/merchants/INVALID_SLUG!!');
      expect(badSlugRes.status).toBe(400);
    });
  });

  describe('Hardening — Malformed JSON (400) & Rate Limiting (429)', () => {
    test('returns HTTP 400 on malformed JSON body instead of 500', async () => {
      const res = await request(app)
        .post('/api/v1/disputes')
        .set('Content-Type', 'application/json')
        .send('{"brokenJson": ');
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('INVALID_JSON');
    });

    test('returns HTTP 429 when public endpoint rate limit is exceeded', async () => {
      const origLimit = process.env.MERCHANT_RATE_LIMIT_MAX;
      // 3 merchant requests were sent in the previous test from 127.0.0.1; set max to 5
      process.env.MERCHANT_RATE_LIMIT_MAX = '5';

      try {
        const ok1 = await request(app).get('/api/v1/merchants/slug-rate-test-1');
        expect(ok1.status).toBe(404);
        const ok2 = await request(app).get('/api/v1/merchants/slug-rate-test-2');
        expect(ok2.status).toBe(404);
        const limited = await request(app).get('/api/v1/merchants/slug-rate-test-3');
        expect(limited.status).toBe(429);
        expect(limited.body.error).toBe('RATE_LIMITED');
      } finally {
        if (origLimit === undefined) delete process.env.MERCHANT_RATE_LIMIT_MAX;
        else process.env.MERCHANT_RATE_LIMIT_MAX = origLimit;
      }
    });
  });
});
