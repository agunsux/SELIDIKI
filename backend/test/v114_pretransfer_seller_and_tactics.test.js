'use strict';

process.env.NODE_ENV = 'test';
process.env.ENTITY_HMAC_SECRET = 'test-v114-pretransfer-seller-hmac-secret-0000';
process.env.JWT_SECRET = 'test-v114-pretransfer-seller-jwt-secret';

const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');

const { createKnexInstance } = require('../db/knex');
const repositories = require('../repositories');
const sqlite = require('../repositories/sqliteDb');
const v1Routes = require('../routes/v1Hardened');
const ScamAnalyzerService = require('../services/scamAnalyzerService');
const SocialEngineeringService = require('../services/socialEngineeringService');
const AccountValidationService = require('../services/accountValidationService');
const PreTransferCheckService = require('../services/preTransferCheckService');
const VerifiedSellerService = require('../services/verifiedSellerService');
const EntityNormalizer = require('../utils/entityNormalizer');
const CacheProvider = require('../utils/cacheProvider');

let db;
let app;
let globalFetchSpy;
let adminToken;

beforeAll(async () => {
  globalFetchSpy = jest.spyOn(global, 'fetch').mockImplementation(() => {
    throw new Error('Unexpected real network call in v114 test!');
  });

  db = createKnexInstance(':memory:');
  sqlite.setDb(db);
  await repositories.ensureSchema();

  app = express();
  app.use(express.json());
  app.use('/api/v1', v1Routes);
  app.use((err, _req, res, _next) => {
    const status = err?.statusCode || err?.status || 500;
    res.status(status).json({
      error: err?.code || 'INTERNAL_SERVER_ERROR',
      message: err?.message || 'Error',
      statusCode: status,
    });
  });

  adminToken = jwt.sign(
    { sub: 'admin-v114', uid: 'admin-v114', role: 'admin', email: 'admin@selidiki.id' },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );
});

beforeEach(async () => {
  await db('verified_sellers').del();
  await db('bank_validation_cache').del();
  await db('moderation_audit_logs').del();
  await db('waitlist_entries').del();
  await db('fraud_reports').del();
  await db('lookup_logs').del();
  await db('fraud_signals').del();
  await db('entities').del();
  await db('daily_quota_usage').del();
  if (CacheProvider._memory) CacheProvider._memory.clear();
});

afterAll(async () => {
  expect(globalFetchSpy).not.toHaveBeenCalled();
  globalFetchSpy.mockRestore();
  sqlite.setDb();
  await db?.destroy();
});

describe('SELIDIKI v1.14 — Social Engineering Explainer', () => {
  test('detects all 6 Indonesian social engineering tactics and returns nextSteps + official escalation links', async () => {
    const sample =
      'DARURAT! Rekening Anda akan diblokir dalam 10 menit oleh CS resmi bank. Segera kirim kode OTP dan PIN m-banking. Unduh surat tilang file.apk ini. Dapatkan tugas berbayar like & subscribe komisi harian profit pasti 200%. Wajib DP dulu transfer langsung tanpa rekber ke rekening berbeda.';

    const analysis = await ScamAnalyzerService.analyzeText({
      text: sample,
      source: 'chat',
    });

    const codes = analysis.tactics.map((t) => t.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'FAKE_URGENCY',
        'CREDENTIAL_REQUEST',
        'AUTHORITY_IMPERSONATION',
        'MALICIOUS_ATTACHMENT',
        'TOO_GOOD_TO_BE_TRUE',
        'NON_ESCROW_REDIRECT',
      ])
    );
    expect(analysis.nextSteps.length).toBeGreaterThanOrEqual(1);
    expect(analysis.nextSteps.length).toBeLessThanOrEqual(3);
    expect(analysis.officialEscalationLinks.map((l) => l.url)).toEqual(
      expect.arrayContaining(['https://iasc.ojk.go.id', 'https://cekrekening.id'])
    );
  });

  test('returns neutral nextSteps without escalation links when risk score is low', () => {
    const res = SocialEngineeringService.analyze({
      text: 'Halo kak, apakah stok baju ukuran M masih tersedia?',
      signals: [],
      riskScore: 0,
    });
    expect(res.tactics).toHaveLength(0);
    expect(res.nextSteps.length).toBeGreaterThanOrEqual(1);
    expect(res.officialEscalationLinks).toHaveLength(0);
  });
});

describe('SELIDIKI v1.14 — Pre-Transfer Check & Account Validation Adapter', () => {
  test('returns neutral status and not_configured accountValidation when env vars are unset', async () => {
    const res = await request(app)
      .post('/api/v1/check/pre-transfer')
      .send({
        bankCode: 'BCA',
        accountNumber: '1234567890',
        phoneNumber: '081234567890',
        sellerName: 'Toko Amanah',
      });

    expect(res.status).toBe(200);
    expect(res.body.risk.score).toBe(0);
    expect(res.body.risk.label).toBe('BELUM_ADA_LAPORAN');
    expect(res.body.risk.displayMessage).toMatch(/Belum ada laporan tercatat — tetap waspada/i);
    expect(res.body.risk.displayMessage).not.toMatch(/Dijamin Aman/i);
    expect(res.body.accountValidation.status).toBe('not_configured');
    expect(res.body.accountValidation.configured).toBe(false);
    expect(res.body.verifiedSeller).toBeNull();
  });

  test('detects reported bank account and active verified seller match', async () => {
    // 1. Seed a reported bank account
    const reportedNorm = EntityNormalizer.normalizeBankAccount('9988776655', 'MANDIRI');
    const nowIso = new Date().toISOString();
    await db('entities').insert({
      id: 'ent-mandiri-v114',
      entity_type: 'BANK_ACCOUNT',
      lookup_hash: reportedNorm.lookupHash,
      bank_code: reportedNorm.bankCode,
      masked_display: reportedNorm.maskedDisplay,
      risk_score: 75,
      approved_reports_count: 3,
      primary_category: 'marketplace_scam',
      source_type: 'community',
      source_name: 'community',
      created_at: nowIso,
      updated_at: nowIso,
    });

    const reportedRes = await request(app)
      .post('/api/v1/check/pre-transfer')
      .send({
        bankCode: 'MANDIRI',
        accountNumber: '9988776655',
        contextNote: 'Wajib DP dulu, tanpa rekber, segera transfer!',
      });

    expect(reportedRes.status).toBe(200);
    expect(reportedRes.body.risk.score).toBeGreaterThanOrEqual(75);
    expect(reportedRes.body.risk.label).toBe('RISIKO_TINGGI');
    expect(reportedRes.body.tactics.map((t) => t.code)).toContain('NON_ESCROW_REDIRECT');
    expect(reportedRes.body.officialEscalationLinks.map((l) => l.url)).toContain('https://iasc.ojk.go.id');

    // 2. Seed an approved Verified Seller and verify pre-transfer links it
    const applied = await VerifiedSellerService.apply({
      slug: 'toko-pilot-v114',
      businessName: 'Toko Pilot Nusantara',
      category: 'jastip',
      city: 'Jakarta Selatan',
      phone: '081200001122',
      bankCode: 'BCA',
      accountNumber: '4455667788',
    });
    await VerifiedSellerService.moderateStatus(applied.id, { status: 'verified', note: 'OK' });

    const sellerCheck = await request(app)
      .post('/api/v1/check/pre-transfer')
      .send({
        bankCode: 'BCA',
        accountNumber: '4455667788',
      });

    expect(sellerCheck.status).toBe(200);
    expect(sellerCheck.body.verifiedSeller).toBeTruthy();
    expect(sellerCheck.body.verifiedSeller.slug).toBe('toko-pilot-v114');
    expect(sellerCheck.body.verifiedSeller.maskedAccount).not.toContain('4455667788');
  });

  test('caches mocked account validation result in SQLite and treats mismatch as neutral signal', async () => {
    const mockFetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        is_success: true,
        data: { account_name: 'BUDI SANTOSO' },
      }),
    }));
    const env = {
      ACCOUNT_VALIDATION_PROVIDER: 'mock_provider',
      ACCOUNT_VALIDATION_API_KEY: 'mock-test-key',
      ACCOUNT_VALIDATION_API_URL: 'https://mock.local/validate',
    };
    const norm = EntityNormalizer.normalizeBankAccount('7778889990', 'BNI');

    const first = await AccountValidationService.validateAndCompare({
      bankCode: norm.bankCode,
      accountNumber: norm.accountNumber,
      lookupHash: norm.lookupHash,
      sellerName: 'Toko Sinar Jaya',
      env,
      fetchImpl: mockFetch,
    });
    expect(first.status).toBe('mismatch');
    expect(first.accountNameMatch).toBe('mismatch');
    expect(first.accountHolderName).toBe('BUDI SANTOSO');
    expect(first.cached).toBe(false);
    expect(first.neutralNote).toMatch(/netral|keluarga|kasir|badan usaha/i);
    expect(first.neutralNote).not.toMatch(/\bpenipu\b/i);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Second call must hit cache (0 extra fetch calls)
    if (CacheProvider._memory) CacheProvider._memory.clear(); // force SQLite persistent cache check
    const second = await AccountValidationService.validateAndCompare({
      bankCode: norm.bankCode,
      accountNumber: norm.accountNumber,
      lookupHash: norm.lookupHash,
      sellerName: 'Budi Santoso',
      env,
      fetchImpl: mockFetch,
    });
    expect(second.cached).toBe(true);
    expect(second.accountNameMatch).toBe('match');
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Also verify PreTransferCheckService returns neutral verdict on mismatch
    const combined = await PreTransferCheckService.check({
      bankCode: 'BNI',
      accountNumber: '7778889990',
      sellerName: 'Nama Berbeda Total',
      validationEnv: env,
      validationFetchImpl: mockFetch,
    });
    expect(combined.risk.score).toBe(0);
    expect(combined.accountValidation.accountNameMatch).toBe('mismatch');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});

describe('SELIDIKI v1.14 — Verified Seller Lifecycle (/v/[slug], /admin)', () => {
  test('pending seller is hidden publicly -> admin approves (masked only) -> admin revokes (404)', async () => {
    const rawPhone = '081299998877';
    const rawAccount = '5566778899';

    // 1. Public apply -> status pending
    const applyRes = await request(app)
      .post('/api/v1/public/sellers/apply')
      .send({
        slug: 'jastip-surya-pilot',
        businessName: 'Jastip Surya Pilot',
        category: 'jastip',
        city: 'Surabaya',
        phone: rawPhone,
        bankCode: 'BCA',
        accountNumber: rawAccount,
        platformLinks: ['https://instagram.com/jastipsurya'],
        notesPublic: 'Order hanya lewat WA resmi',
        applicantContact: 'owner@jastipsurya.example',
      });

    expect(applyRes.status).toBe(201);
    expect(applyRes.body.status).toBe('pending');
    expect(applyRes.body.maskedPhone).not.toContain(rawPhone);
    expect(applyRes.body.maskedAccount).not.toContain(rawAccount);
    const sellerId = applyRes.body.id;

    // 2. Public GET returns 404 while pending
    const pendingPublic = await request(app).get('/api/v1/public/sellers/jastip-surya-pilot');
    expect(pendingPublic.status).toBe(404);

    // 3. Admin GET requires auth
    const unauthAdmin = await request(app).get('/api/v1/admin/sellers');
    expect(unauthAdmin.status).toBe(401);

    // 4. Admin lists pending & approves -> verified
    const adminList = await request(app)
      .get('/api/v1/admin/sellers?status=pending')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminList.status).toBe(200);
    expect(adminList.body.items).toHaveLength(1);

    const approveRes = await request(app)
      .patch(`/api/v1/admin/sellers/${sellerId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'verified', note: 'Terverifikasi pilot' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.seller.status).toBe('verified');
    expect(approveRes.body.seller.verifiedAt).toBeTruthy();

    // 5. Public GET now returns 200 with strictly masked data
    const livePublic = await request(app).get('/api/v1/public/sellers/jastip-surya-pilot');
    expect(livePublic.status).toBe(200);
    const bodyStr = JSON.stringify(livePublic.body);
    expect(livePublic.body.businessName).toBe('Jastip Surya Pilot');
    expect(livePublic.body.verificationLabel).toMatch(/Terverifikasi Pilot SELIDIKI/i);
    expect(bodyStr).not.toContain(rawPhone);
    expect(bodyStr).not.toContain(rawAccount);
    expect(bodyStr).not.toContain('owner@jastipsurya.example');
    expect(livePublic.body.phoneHmac).toBeUndefined();
    expect(livePublic.body.accountHmac).toBeUndefined();

    // 6. Admin revokes -> public returns 404 again
    const revokeRes = await request(app)
      .patch(`/api/v1/admin/sellers/${sellerId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'revoked', note: 'Permintaan pemilik' });
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.body.seller.status).toBe('revoked');

    const revokedPublic = await request(app).get('/api/v1/public/sellers/jastip-surya-pilot');
    expect(revokedPublic.status).toBe(404);

    // 7. Audit trail written
    const audits = await db('moderation_audit_logs').where({ target_type: 'VERIFIED_SELLER', target_id: sellerId });
    expect(audits.length).toBe(2);
  });
});

describe('SELIDIKI v1.14 — Radar weeklyTrends & Waitlist keluarga_tahunan', () => {
  test('/api/v1/radar returns weeklyTrends anonymous aggregate structure', async () => {
    await db('lookup_logs').insert({
      id: 'lk-1',
      query_id: 'q-1',
      entity_id: null,
      entity_type: 'BANK_ACCOUNT',
      lookup_hash: 'hash-1',
      risk_score: 0,
      risk_label: 'BELUM_ADA_LAPORAN',
      cache_hit: 0,
      created_at: new Date().toISOString(),
    });

    const res = await request(app).get('/api/v1/radar');
    expect(res.status).toBe(200);
    expect(res.body.weeklyTrends).toBeDefined();
    expect(res.body.weeklyTrends.windowDays).toBe(7);
    expect(res.body.weeklyTrends.totalLookups).toBe(1);
    expect(res.body.weeklyTrends.dailySeries).toHaveLength(7);
    expect(res.body.weeklyTrends.hasLowVolume).toBe(true);
    expect(res.body.weeklyTrends.byEntityType[0]).toEqual({ entityType: 'BANK_ACCOUNT', count: 1 });
  });

  test('/api/v1/waitlist accepts planInterest keluarga_tahunan and deviceCount', async () => {
    const res = await request(app)
      .post('/api/v1/waitlist')
      .send({
        email: 'keluarga.v114@example.com',
        planInterest: 'keluarga_tahunan',
        deviceCount: 4,
        note: 'Untuk HP orang tua di rumah',
      });

    expect(res.status).toBe(201);
    expect(res.body.planInterest).toBe('keluarga_tahunan');
    expect(res.body.deviceCount).toBe(4);
    expect(res.body.message).toMatch(/SELIDIKI Keluarga/i);

    const row = await db('waitlist_entries').first();
    expect(row.plan_interest).toBe('keluarga_tahunan');
    expect(row.device_count).toBe(4);
    expect(row.email_hash).not.toContain('keluarga.v114@example.com');
  });
});
