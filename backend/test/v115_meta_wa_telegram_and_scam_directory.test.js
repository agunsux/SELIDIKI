'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../server');
const knexFactory = require('../db/knex');
const repositories = require('../repositories');
const BotTransportService = require('../services/botTransportService');
const WhatsAppWebhook = require('../services/whatsappWebhookService');
const ScamAnalyzerService = require('../services/scamAnalyzerService');
const SocialEngineeringService = require('../services/socialEngineeringService');
const Normalizer = require('../utils/entityNormalizer');

const JWT_SECRET = process.env.JWT_SECRET || 'selidiki_secret_key_change_in_production';

function signWa(raw, secret) {
  return `sha256=${crypto.createHmac('sha256', secret).update(Buffer.from(raw, 'utf8')).digest('hex')}`;
}

function waPayload(phoneId, messages) {
  return JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: phoneId }, messages } }] }],
  });
}

describe('SELIDIKI v1.15 — Meta 2026 WA Shield, Telegram Rp 0, Late-2026 Modus & Curated Scam Directory', () => {
  let dir;
  let db;
  let oldEnv;
  let adminToken;
  let userToken;
  let outbound;
  let globalFetchSpy;

  const WA_SECRET = 'wa-v115-app-secret';
  const WA_PHONE_ID = '555666777888';
  const TG_TOKEN = '999888:test-tg-token-v115';
  const TG_SECRET = 'tg-v115-webhook-secret-xyz';

  beforeAll(() => {
    oldEnv = { ...process.env };
    adminToken = jwt.sign({ uid: 'v115-admin', role: 'admin' }, JWT_SECRET, { expiresIn: '15m' });
    userToken = jwt.sign({ uid: 'v115-reporter', role: 'user' }, JWT_SECRET, { expiresIn: '15m' });
    globalFetchSpy = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Real network forbidden in v1.15 tests'));
  });

  beforeEach(async () => {
    outbound = [];
    BotTransportService.setFetchImpl(async (url, init) => {
      outbound.push({ url, body: init?.body ? JSON.parse(init.body) : null });
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    });

    process.env.ENTITY_HMAC_SECRET = '0123456789abcdef0123456789abcdef';
    process.env.PUBLIC_SITE_URL = 'https://selidiki.id';
    process.env.WHATSAPP_ACCESS_TOKEN = 'wa-token-test';
    process.env.WHATSAPP_PHONE_NUMBER_ID = WA_PHONE_ID;
    process.env.WHATSAPP_VERIFY_TOKEN = 'wa-verify-test';
    process.env.WHATSAPP_APP_SECRET = WA_SECRET;
    process.env.WHATSAPP_FREE_MONTHLY_LIMIT = '50';
    process.env.WHATSAPP_GLOBAL_MONTHLY_LIMIT = '10';
    process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME = 'SelidikiTestBot';
    process.env.TELEGRAM_BOT_TOKEN = TG_TOKEN;
    process.env.TELEGRAM_WEBHOOK_SECRET = TG_SECRET;
    process.env.BOT_DAILY_QUOTA_MAX = '100';
    process.env.PUBLIC_DAILY_QUOTA_MAX = '500';
    process.env.WEBHOOK_RATE_LIMIT_MAX = '2000';
    process.env.API_RATE_LIMIT_MAX = '2000';
    process.env.REPORTS_RATE_LIMIT_MAX = '2000';

    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'selidiki-v115-'));
    db = knexFactory.createKnexInstance(path.join(dir, 'v115.sqlite'));
    repositories.setDatabase(db);
    await repositories.ensureSchema();
  });

  afterEach(async () => {
    await WhatsAppWebhook.drain();
    BotTransportService.resetFetchImpl();
    repositories.setDatabase(null);
    await db?.destroy();
    fs.rmSync(dir, { recursive: true, force: true });
    for (const k of Object.keys(process.env)) {
      if (!(k in oldEnv)) delete process.env[k];
    }
    Object.assign(process.env, oldEnv);
  });

  afterAll(async () => {
    globalFetchSpy.mockRestore();
    await knexFactory.destroy().catch(() => {});
  });

  test('WhatsApp Bot enforces One-Reply, Meta 4.7 scope guard, NIK/card PII block, soft cap 80%, and hard cap', async () => {
    const nowTs = () => String(Math.floor(Date.now() / 1000));
    const sendWa = async (id, text, from = '6281200001111') => {
      const raw = waPayload(WA_PHONE_ID, [{ id, from, timestamp: nowTs(), type: 'text', text: { body: text } }]);
      const res = await request(app)
        .post('/api/v1/webhooks/whatsapp')
        .type('json')
        .set('X-Hub-Signature-256', signWa(raw, WA_SECRET))
        .send(raw);
      expect(res.status).toBe(200);
      await WhatsAppWebhook.drain();
    };

    // 1. Off-topic general AI prompt (Meta Pasal 4.7)
    await sendWa('wamid.offtopic', 'Buatkan esai panjang tentang sejarah revolusi industri');
    expect(outbound).toHaveLength(1);
    expect(outbound[0].body.text.body).toMatch(/khusus membantu cek indikasi penipuan/i);
    expect(outbound[0].body.text.body).toContain('https://selidiki.id/check');

    // 2. Sensitive NIK 16-digit prompt — must NOT store raw NIK in DB or echo it back
    const fakeNik = '3174012345678901';
    await sendWa('wamid.nik', `Tolong cek NIK saya ${fakeNik}`);
    expect(outbound).toHaveLength(2);
    const nikReply = outbound[1].body.text.body;
    expect(nikReply).toMatch(/NIK\/KTP/i);
    expect(nikReply).not.toContain(fakeNik);
    const usageDump = JSON.stringify(await db('bot_usage_logs').select('*'));
    expect(usageDump).not.toContain(fakeNik);

    // 3. Soft cap (>= 80% of 10 -> 8 sends) appends Web PWA / Telegram CTA
    for (let i = 0; i < 6; i += 1) {
      await sendWa(`wamid.fill.${i}`, 'menu', `62812000022${i}0`);
    }
    expect(outbound).toHaveLength(8);
    await sendWa('wamid.softcap', '081234567890', '6281200003333');
    expect(outbound).toHaveLength(9);
    const softReply = outbound[8].body.text.body;
    expect(softReply).toContain('https://selidiki.id/check');
    expect(softReply).toContain('https://t.me/SelidikiTestBot');

    // 4. 10th send hits cap boundary; 11th MUST stop sending outbound Graph API calls
    await sendWa('wamid.tenth', '081234567891', '6281200004444');
    expect(outbound).toHaveLength(10);
    await sendWa('wamid.overcap', '081234567892', '6281200005555');
    expect(outbound).toHaveLength(10); // hard cap stopped Graph API call!

    const capLog = await db('bot_usage_logs').where({ action_type: 'QUOTA_HARD_CAP_REACHED' }).first();
    expect(capLog).toBeTruthy();
  });

  test('Telegram Bot Rp 0 validates secret, skips gracefully when disabled, and responds to /start and /cek', async () => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    const disabled = await request(app)
      .post('/api/v1/webhooks/telegram')
      .send({ update_id: 10, message: { chat: { id: 777 }, text: '/start' } });
    expect(disabled.status).toBe(503);

    process.env.TELEGRAM_BOT_TOKEN = TG_TOKEN;
    const badSecret = await request(app)
      .post('/api/v1/webhooks/telegram')
      .set('X-Telegram-Bot-Api-Secret-Token', 'wrong')
      .send({ update_id: 11, message: { chat: { id: 777 }, text: '/start' } });
    expect(badSecret.status).toBe(401);

    const startRes = await request(app)
      .post('/api/v1/webhooks/telegram')
      .set('X-Telegram-Bot-Api-Secret-Token', TG_SECRET)
      .send({ update_id: 12, message: { chat: { id: 777 }, from: { id: 777 }, text: '/start' } });
    expect(startRes.status).toBe(200);
    expect(outbound).toHaveLength(1);
    expect(outbound[0].body.text).toContain('/cek');

    const cekRes = await request(app)
      .post('/api/v1/webhooks/telegram')
      .set('X-Telegram-Bot-Api-Secret-Token', TG_SECRET)
      .send({
        update_id: 13,
        message: {
          chat: { id: 777 },
          from: { id: 777 },
          text: '/cek Ayo kerjakan tugas nonton drama China pasti untung 35% dalam 10 hari, kirim OTP!',
        },
      });
    expect(cekRes.status).toBe(200);
    expect(outbound).toHaveLength(2);
    expect(outbound[1].body.text).toMatch(/RISIKO TINGGI|PERLU WASPADA/);
    expect(outbound[1].body.text).toContain('https://selidiki.id/sanggah');
  });

  test('detects all 5 late-2026 OJK Satgas PASTI modus patterns', async () => {
    const cases = [
      ['Tugas nonton drama China dan walk-to-earn dibayar tiap hari deposit dulu', 'TASK_DRAMA_WALK_TO_EARN'],
      ['Tenang saja, izin OJK sedang diproses minggu depan pasti keluar', 'FAKE_OJK_PROCESSING_CLAIM'],
      ['Dapatkan jatah alokasi saham IPO khusus VIP lewat link aplikasi ini', 'FAKE_IPO_SHARE_ALLOCATION'],
      ['Gabung Koperasi Syariah modal usaha imbal hasil pasti 35% dalam 10-15 hari', 'FAKE_COOP_SHARIA_FIXED_RETURN'],
      ['Peringatan corporate banking Anda: segera masukkan OTP token bisnis untuk aktivasi', 'CORPORATE_BANKING_OTP_PHISHING'],
    ];
    for (const [text, expectedCode] of cases) {
      const res = await ScamAnalyzerService.analyzeText({ text });
      const codes = res.signals.map((s) => s.code);
      expect(codes).toContain(expectedCode);
      const se = SocialEngineeringService.analyze({ text, signals: res.signals, riskScore: res.risk.score });
      expect(se.tactics.length).toBeGreaterThan(0);
    }
  });

  test('Linked multi-entity report, UU PDP masking, HMAC directory lookup, and admin bulk-import + approve/reject/dispute', async () => {
    const rawPhone = '081234568890';
    const rawAccount = '9876544821';
    const rawDomain = 'phish-test-v115.example';

    // 1. Submit linked multi-entity report (PHONE primary + BANK_ACCOUNT & URL_DOMAIN linked)
    const repRes = await request(app)
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        entityType: 'PHONE',
        value: rawPhone,
        category: 'marketplace_scam',
        province: 'DKI Jakarta',
        description: 'Laporan uji multi-entitas terhubung.',
        linkedEntities: [
          { entityType: 'BANK_ACCOUNT', bankCode: 'BCA', value: rawAccount },
          { entityType: 'URL_DOMAIN', value: `https://${rawDomain}/login` },
        ],
      });
    expect(repRes.status).toBe(201);
    expect(repRes.body.caseGroupId).toBeTruthy();
    expect(repRes.body.linkedEntities).toHaveLength(2);
    expect(JSON.stringify(repRes.body)).not.toContain(rawPhone);
    expect(JSON.stringify(repRes.body)).not.toContain(rawAccount);

    // 2. PENDING reports MUST NOT appear in public scam directory
    const beforeApprove = await request(app).get('/api/v1/public/scam-directory?type=all');
    expect(beforeApprove.status).toBe(200);
    expect(beforeApprove.body.items).toHaveLength(0);

    // 3. Approve primary and linked reports
    const idsToApprove = [repRes.body.reportId, ...repRes.body.linkedEntities.map((l) => l.reportId)];
    for (const rid of idsToApprove) {
      const mod = await request(app)
        .patch(`/api/v1/admin/reports/${rid}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'APPROVED', scoreDelta: 30, note: 'Terverifikasi test v1.15' });
      expect(mod.status).toBe(200);
    }

    // 4. Public directory returns masked displays ONLY, linked count > 0, and ZERO raw PII
    const dirRes = await request(app).get('/api/v1/public/scam-directory?type=all');
    expect(dirRes.status).toBe(200);
    expect(dirRes.body.items.length).toBe(3);
    const dumped = JSON.stringify(dirRes.body);
    expect(dumped).not.toContain(rawPhone);
    expect(dumped).not.toContain(rawAccount);
    expect(dumped).toContain('0812-••••-8890');
    expect(dumped).toContain('BCA •••• 4821');
    const phoneItem = dirRes.body.items.find((i) => i.entityType === 'phone');
    expect(phoneItem.linkedEntitiesCount).toBe(2);
    expect(phoneItem.disputeUrl).toBeTruthy();

    // 5. Full-number lookup matches via keyed HMAC-SHA256 without exposing raw number
    const hmacPhone = await request(app).get(`/api/v1/public/scam-directory?type=phone&q=${encodeURIComponent(rawPhone)}`);
    expect(hmacPhone.status).toBe(200);
    expect(hmacPhone.body.queryMatchedByHash).toBe(true);
    expect(hmacPhone.body.items).toHaveLength(1);
    expect(hmacPhone.body.items[0].maskedValue).toBe('0812-••••-8890');
    expect(JSON.stringify(hmacPhone.body)).not.toContain(rawPhone);

    // 6. Admin bulk-import curated reports (autoApprove: true) + audit log + zero raw PII
    const importPhone = '081399997766';
    const importRes = await request(app)
      .post('/api/v1/admin/reports/bulk-import')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        autoApprove: true,
        items: [
          {
            entityType: 'PHONE',
            rawValue: importPhone,
            category: 'fake_investment',
            sourceLabel: 'community_verified',
            evidenceSummary: 'Bukti impor uji terkurasi.',
            caseGroupId: 'CASE-BULK-01',
          },
          {
            entityType: 'BANK_ACCOUNT',
            bankCode: 'MANDIRI',
            rawValue: '1230009998811',
            category: 'fake_investment',
            sourceLabel: 'community_verified',
            evidenceSummary: 'Rekening terkait CASE-BULK-01.',
            caseGroupId: 'CASE-BULK-01',
          },
        ],
      });
    expect(importRes.status).toBe(200);
    expect(importRes.body.inserted).toBe(2);
    expect(importRes.body.approved).toBe(2);
    expect(JSON.stringify(importRes.body)).not.toContain(importPhone);
    expect(JSON.stringify(importRes.body)).not.toContain('1230009998811');

    const audit = await db('moderation_audit_logs').where({ action: 'BULK_CURATED_IMPORT' }).first();
    expect(audit).toBeTruthy();
    expect(audit.details).not.toContain(importPhone);

    // 7. Dispute submission works cleanly on imported entity
    const dispRes = await request(app)
      .post('/api/v1/disputes')
      .send({
        entityType: 'PHONE',
        value: importPhone,
        claimantContact: 'pemilik@contoh.invalid',
        reason: 'Nomor ini telah berpindah kepemilikan operator.',
      });
    expect(dispRes.status).toBe(201);

    // 8. Verify masked helper never exposes raw digits
    expect(Normalizer.formatDirectoryMask('BANK_ACCOUNT', 'BCA:1234564821', 'BCA')).toBe('BCA •••• 4821');
    expect(Normalizer.formatDirectoryMask('PHONE', '+6281234568890')).toBe('0812-••••-8890');
  });
});
