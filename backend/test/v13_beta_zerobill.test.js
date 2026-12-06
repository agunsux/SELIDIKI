// test/v13_beta_zerobill.test.js
/**
 * SELIDIKI v1.3 Beta Rp 0 — Verification Suite
 *
 * Covers:
 *  - POST /api/v1/internal/seed-sync (auth, dedup, source: auto_extracted, low initial confidence, PENDING isolation)
 *  - POST /api/v1/waitlist (validation, idempotency, UU PDP HMAC email hashing — zero raw email in DB)
 *  - GET  /api/v1/radar (Cache-Control header, anonymous aggregate telemetry, zero PII)
 *  - Daily Quota Guard (SQLite-backed, hashed actor key only, clean 429)
 *  - WhatsApp voice note / screenshot polite fallback (zero Gemini calls, zero quota cost, Web PWA link)
 *  - Zero-Gemini ScanService (local rule engine for message & URL, clean 422 for screenshot)
 *  - Neutral risk wording for 0-report entities ("Belum ada laporan tercatat — tetap waspada")
 *  - /health beta metadata (wal_ok, local_rule_engine, cronEnabled=false, monetizationEnabled=false)
 */

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');

process.env.NODE_ENV = 'test';
process.env.ENTITY_HMAC_SECRET = 'test-hmac-secret-for-selidiki-v13-beta-00001';
process.env.JWT_SECRET = 'test-jwt-secret-selidiki-v13';
process.env.PILOT_API_KEYS = 'beta-pilot-key-v13';
process.env.PUBLIC_SITE_URL = 'https://selidiki.id';
process.env.ENABLE_CRON = 'false';
process.env.MONETIZATION_ENABLED = 'false';
process.env.API_RATE_LIMIT_MAX = '10000';
process.env.ENTITY_CHECK_RATE_LIMIT_MAX = '10000';
process.env.SCAM_ANALYZE_RATE_LIMIT_MAX = '10000';
process.env.WAITLIST_RATE_LIMIT_MAX = '10000';
process.env.RADAR_RATE_LIMIT_MAX = '10000';
process.env.INTERNAL_SYNC_RATE_LIMIT_MAX = '10000';
process.env.WEBHOOK_RATE_LIMIT_MAX = '10000';

const { createKnexInstance } = require('../db/knex');
const { ensureHardeningSchema, resetMigrationCache } = require('../db/sqliteMigrations');
const repositories = require('../repositories');
const BotTransportService = require('../services/botTransportService');
const WhatsAppWebhook = require('../services/whatsappWebhookService');
const app = require('../server');

const FORBIDDEN_LABEL_REGEX = new RegExp(`\\b${['PEN', 'IPU'].join('')}\\b|${['CONFIRMED', 'SCAMMER'].join('_')}`, 'i');

function signWhatsAppPayload(rawBody, secret) {
  return `sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`;
}

describe('SELIDIKI v1.3 Beta Rp 0 — End-to-End API & Guardrails', () => {
  let tmpDir;
  let dbPath;
  let testDb;
  let outboundCalls;
  let liveFetchSpy;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'selidiki-v13-'));
    dbPath = path.join(tmpDir, 'beta.sqlite');
    testDb = createKnexInstance(dbPath);
    await ensureHardeningSchema(testDb);
    repositories.setDatabase(testDb);
  });

  beforeEach(async () => {
    for (const table of [
      'fraud_reports',
      'risk_score_history',
      'entities',
      'lookup_logs',
      'fraud_signals',
      'waitlist_entries',
      'daily_quota_usage',
      'bot_processed_events',
      'bot_usage_logs',
    ]) {
      await testDb(table).del();
    }

    process.env.SELIDIKI_INTERNAL_API_KEY = 'internal-sync-secret-test-key-32chars';
    process.env.PUBLIC_DAILY_QUOTA_MAX = '500';
    process.env.BOT_DAILY_QUOTA_MAX = '25';
    process.env.WHATSAPP_FREE_MONTHLY_LIMIT = '10';
    process.env.WHATSAPP_ACCESS_TOKEN = 'wa-beta-token';
    process.env.WHATSAPP_PHONE_NUMBER_ID = '999888777';
    process.env.WHATSAPP_VERIFY_TOKEN = 'wa-verify-v13';
    process.env.WHATSAPP_APP_SECRET = 'wa-app-secret-v13';

    outboundCalls = [];
    liveFetchSpy = jest.spyOn(global, 'fetch').mockImplementation(() => {
      throw new Error('Unexpected external network fetch during Beta Rp 0 test');
    });

    BotTransportService.setFetchImpl(async (url, init) => {
      outboundCalls.push({ url, body: JSON.parse(init.body) });
      return { ok: true, status: 200, text: async () => '{"ok":true}' };
    });
  });

  afterEach(() => {
    BotTransportService.setFetchImpl(null);
    if (liveFetchSpy) liveFetchSpy.mockRestore();
  });

  afterAll(async () => {
    resetMigrationCache(testDb);
    await testDb.destroy();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('GET /health Beta Rp 0 metadata & SQLite WAL', () => {
    test('reports wal_ok, local_rule_engine, cronEnabled=false, and monetizationEnabled=false', async () => {
      const res = await request(app).get('/health');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
      expect(res.body.db).toBe('wal_ok');
      expect(res.body.aiMode).toBe('local_rule_engine');
      expect(res.body.cronEnabled).toBe(false);
      expect(res.body.monetizationEnabled).toBe(false);
    });
  });

  describe('POST /api/v1/internal/seed-sync (GitHub Actions sync endpoint)', () => {
    const sampleItems = [
      {
        id: 'sync-case-1',
        phone: '+6281100009101',
        category: 'apk_malware',
        province: 'DKI Jakarta',
        description: 'Pola undangan nikah .apk kurasi publik.',
        sourceRef: 'public_curated:case_1',
      },
      {
        id: 'sync-case-2',
        bankCode: 'BCA',
        account: '0000009102',
        category: 'dp_scam',
        province: 'Jawa Barat',
        description: 'Desakan DP luar escrow.',
        sourceRef: 'public_curated:case_2',
      },
    ];

    test('returns 503 when SELIDIKI_INTERNAL_API_KEY is unset and 401 on wrong x-api-key', async () => {
      delete process.env.SELIDIKI_INTERNAL_API_KEY;
      const unconfigured = await request(app)
        .post('/api/v1/internal/seed-sync')
        .set('x-api-key', 'anything')
        .send({ items: sampleItems });
      expect(unconfigured.status).toBe(503);
      expect(unconfigured.headers['cache-control']).toContain('no-store');

      process.env.SELIDIKI_INTERNAL_API_KEY = 'internal-sync-secret-test-key-32chars';
      const badKey = await request(app)
        .post('/api/v1/internal/seed-sync')
        .set('x-api-key', 'wrong-key')
        .send({ items: sampleItems });
      expect(badKey.status).toBe(401);
    });

    test('inserts curated items as PENDING auto_extracted with confidence=25, deduplicates repeats, and keeps public riskScore=0', async () => {
      const first = await request(app)
        .post('/api/v1/internal/seed-sync')
        .set('x-api-key', process.env.SELIDIKI_INTERNAL_API_KEY)
        .send({ origin: 'github_actions_curated_public', items: sampleItems });

      expect(first.status).toBe(200);
      expect(first.body).toEqual({
        accepted: 2,
        inserted: 2,
        skipped: 0,
        invalid: 0,
        source: 'auto_extracted',
        initialStatus: 'PENDING',
        initialConfidence: 25,
      });

      const reports = await testDb('fraud_reports').select('*');
      expect(reports).toHaveLength(2);
      for (const row of reports) {
        expect(row.status).toBe('PENDING');
        expect(Number(row.confidence)).toBe(25);
        const ev = JSON.parse(row.evidence);
        expect(ev.source).toBe('auto_extracted');
      }

      // Entities must remain unapproved (risk_score = 0, approved_reports_count = 0)
      const entities = await testDb('entities').select('*');
      expect(entities).toHaveLength(2);
      for (const ent of entities) {
        expect(Number(ent.risk_score)).toBe(0);
        expect(Number(ent.approved_reports_count)).toBe(0);
      }

      // Repeat sync must deduplicate cleanly
      const repeat = await request(app)
        .post('/api/v1/internal/seed-sync')
        .set('x-api-key', process.env.SELIDIKI_INTERNAL_API_KEY)
        .send({ origin: 'github_actions_curated_public', items: sampleItems });

      expect(repeat.status).toBe(200);
      expect(repeat.body.inserted).toBe(0);
      expect(repeat.body.skipped).toBe(2);
    });
  });

  describe('POST /api/v1/waitlist (UU PDP HMAC email hash only)', () => {
    test('rejects invalid email (400), registers valid email (201), is idempotent (200), and never stores raw email', async () => {
      const bad = await request(app).post('/api/v1/waitlist').send({ email: 'not-an-email' });
      expect(bad.status).toBe(400);

      const rawEmail = 'pemilik.toko.umkm@contoh.id';
      const first = await request(app)
        .post('/api/v1/waitlist')
        .send({ email: rawEmail, planInterest: 'verified_umkm', note: 'Toko batik online' });
      expect(first.status).toBe(201);
      expect(first.headers['cache-control']).toContain('no-store');
      expect(first.body.status).toBe('REGISTERED');
      expect(first.body.monetizationEnabled).toBe(false);

      const rows = await testDb('waitlist_entries').select('*');
      expect(rows).toHaveLength(1);
      expect(/^[a-f0-9]{64}$/.test(rows[0].email_hash)).toBe(true);
      expect(JSON.stringify(rows)).not.toContain(rawEmail);

      const second = await request(app)
        .post('/api/v1/waitlist')
        .send({ email: rawEmail.toUpperCase(), planInterest: 'pro_umkm' });
      expect(second.status).toBe(200);
      expect(second.body.status).toBe('ALREADY_REGISTERED');
    });
  });

  describe('GET /api/v1/radar (Anonymous aggregates + Cache-Control)', () => {
    test('returns anonymous modus stats with s-maxage=60 header and zero PII', async () => {
      await request(app)
        .post('/api/v1/internal/seed-sync')
        .set('x-api-key', process.env.SELIDIKI_INTERNAL_API_KEY)
        .send({
          items: [
            {
              id: 'rad-1',
              phone: '+6281234560001',
              category: 'apk_malware',
              province: 'DKI Jakarta',
              description: 'Contoh radar.',
            },
          ],
        });

      const res = await request(app).get('/api/v1/radar');
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('public, s-maxage=60, stale-while-revalidate=300');
      expect(res.body.betaMode).toBe(true);
      expect(res.body.stats.totalEntitiesTracked).toBe(1);
      expect(res.body.stats.pendingReportsTotal).toBe(1);
      expect(res.body.topCategories).toEqual([{ category: 'apk_malware', count: 1 }]);

      const serialized = JSON.stringify(res.body);
      expect(serialized).not.toContain('081234560001');
      expect(serialized).not.toContain('6281234560001');
    });
  });

  describe('Daily Quota Guard & Neutral Status Policy', () => {
    test('returns 429 DAILY_QUOTA_EXCEEDED once PUBLIC_DAILY_QUOTA_MAX is reached and stores only hashed actor keys', async () => {
      process.env.PUBLIC_DAILY_QUOTA_MAX = '2';

      const r1 = await request(app)
        .post('/api/v1/entity/check')
        .set('X-API-Key', 'beta-pilot-key-v13')
        .send({ type: 'PHONE', value: '081200001111' });
      expect(r1.status).toBe(200);
      expect(r1.body.risk.label).toBe('BELUM_ADA_LAPORAN');
      expect(r1.body.risk.displayMessage).toContain('Belum ada laporan tercatat — tetap waspada');
      expect(r1.body.risk.displayMessage).not.toMatch(/dijamin aman|aman terpercaya/i);

      const r2 = await request(app)
        .post('/api/v1/entity/check')
        .set('X-API-Key', 'beta-pilot-key-v13')
        .send({ type: 'PHONE', value: '081200002222' });
      expect(r2.status).toBe(200);

      const r3 = await request(app)
        .post('/api/v1/entity/check')
        .set('X-API-Key', 'beta-pilot-key-v13')
        .send({ type: 'PHONE', value: '081200003333' });
      expect(r3.status).toBe(429);
      expect(r3.body.error).toBe('DAILY_QUOTA_EXCEEDED');

      const quotaRows = await testDb('daily_quota_usage').select('*');
      expect(quotaRows).toHaveLength(1);
      expect(quotaRows[0].quota_key).not.toContain('127.0.0.1');
    });
  });

  describe('WhatsApp Voice/Screenshot Fallback & Bot Daily Quota Guard', () => {
    test('replies politely to voice notes & screenshots with Web PWA link and 0 quota cost, and enforces BOT_DAILY_QUOTA_MAX', async () => {
      process.env.BOT_DAILY_QUOTA_MAX = '1';
      const sender = '6281299990001';

      const sendWa = async (messages) => {
        const raw = JSON.stringify({
          object: 'whatsapp_business_account',
          entry: [{ id: 'e1', changes: [{ field: 'messages', value: {
            metadata: { phone_number_id: process.env.WHATSAPP_PHONE_NUMBER_ID },
            messages: messages.map(msg => ({ timestamp: String(Math.floor(Date.now() / 1000)), ...msg })),
          } }] }],
        });
        const response = await request(app)
          .post('/api/v1/webhooks/whatsapp')
          .set('Content-Type', 'application/json')
          .set('X-Hub-Signature-256', signWhatsAppPayload(raw, process.env.WHATSAPP_APP_SECRET))
          .send(raw);
        await WhatsAppWebhook.drain();
        return response;
      };

      // Voice note -> polite fallback, 0 quota cost, 0 external AI calls
      const voiceRes = await sendWa([
        { id: 'wamid.voice.1', from: sender, type: 'voice', voice: { id: 'v1' } },
      ]);
      expect(voiceRes.status).toBe(200);
      expect(outboundCalls).toHaveLength(1);
      expect(outboundCalls[0].body.text.body).toContain('hanya memproses pesan teks');
      expect(outboundCalls[0].body.text.body).toContain('https://selidiki.id/check');
      expect(FORBIDDEN_LABEL_REGEX.test(outboundCalls[0].body.text.body)).toBe(false);

      // Image/screenshot without caption -> polite fallback, 0 quota cost
      const imgRes = await sendWa([
        { id: 'wamid.img.1', from: sender, type: 'image', image: { id: 'i1' } },
      ]);
      expect(imgRes.status).toBe(200);
      expect(outboundCalls).toHaveLength(2);
      expect(outboundCalls[1].body.text.body).toContain('tidak mengurangi kuota');

      // 1st text check -> succeeds (neutral BELUM_ADA_LAPORAN wording)
      const text1 = await sendWa([
        { id: 'wamid.txt.1', from: sender, type: 'text', text: { body: '081234567890' } },
      ]);
      expect(text1.status).toBe(200);
      expect(outboundCalls).toHaveLength(3);
      expect(outboundCalls[2].body.text.body).toContain('Belum ada laporan tercatat — tetap waspada');

      // 2nd text check -> blocked by BOT_DAILY_QUOTA_MAX=1
      const text2 = await sendWa([
        { id: 'wamid.txt.2', from: sender, type: 'text', text: { body: 'BCA 1234567890' } },
      ]);
      expect(text2.status).toBe(200);
      expect(outboundCalls).toHaveLength(4);
      expect(outboundCalls[3].body.text.body).toContain('harian');

      // Confirmed zero external live fetch calls (zero Gemini calls)
      expect(liveFetchSpy).not.toHaveBeenCalled();
    });
  });

  describe('Zero-Gemini ScanService (/api/v1/scan/*)', () => {
    test('scans message and URL locally without Gemini and rejects raw screenshot cleanly (422)', async () => {
      const msgRes = await request(app)
        .post('/api/v1/scan/message')
        .send({ message: 'Undangan nikah terlampir undangan.apk, kirim kode OTP sekarang.' });
      expect(msgRes.status).toBe(200);
      expect(msgRes.body.data.engine).toBe('local_rule_engine');
      expect(msgRes.body.data.risk_score).toBeGreaterThanOrEqual(70);

      const urlRes = await request(app)
        .post('/api/v1/scan/url')
        .send({ url: 'http://xn--bca-verifikasi.xyz/klaim-hadiah' });
      expect(urlRes.status).toBe(200);
      expect(urlRes.body.data.engine).toBe('local_rule_engine');
      expect(urlRes.body.data.risk_score).toBeGreaterThanOrEqual(50);

      const shotRes = await request(app)
        .post('/api/v1/scan/screenshot')
        .send({ image_base64: 'data:image/png;base64,iVBORw0KGgo=' });
      expect(shotRes.status).toBe(422);

      expect(liveFetchSpy).not.toHaveBeenCalled();
    });
  });
});
