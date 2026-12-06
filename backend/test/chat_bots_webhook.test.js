// test/chat_bots_webhook.test.js
/**
 * SELIDIKI v1.2 — Telegram Bot & WhatsApp Cloud API Webhook Verification Suite
 *
 * Covers:
 *  - Telegram secret token validation (401/200), disabled channel (503)
 *  - Direct phone lookup, direct bank/e-wallet lookup (BCA 1234567890), forwarded scam chat (+ entity auto-check)
 *  - Strict webhook idempotency (duplicate update_id / message.id ignored, zero double-reply or double-quota)
 *  - WhatsApp GET challenge verification (200/403) & POST X-Hub-Signature-256 HMAC-SHA256 verification (401/200)
 *  - Status receipt ignore, unsupported media polite reply (0 quota cost)
 *  - Per-channel monthly quota enforcement (WhatsApp free tier; /help free)
 *  - UU PDP proof: zero raw Telegram chat/user IDs or WhatsApp phones in bot_usage_logs / bot_processed_events
 *  - Non-definitive language compliance across every generated reply (0 prohibited words, <= 1200 chars)
 *  - GET /health bot flags, GET /api/v1/admin/metrics botStats, verifyProdEnv optional/partial checks, setupTelegramWebhook helper
 */
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../server');
const knexFactory = require('../db/knex');
const repositories = require('../repositories');
const BotTransportService = require('../services/botTransportService');
const WhatsAppWebhook = require('../services/whatsappWebhookService');
const ReportService = require('../services/reportService');
const verifyProdEnv = require('../scripts/verifyProdEnv');
const { registerTelegramWebhook } = require('../scripts/setupTelegramWebhook');

const JWT_SECRET = process.env.JWT_SECRET || 'selidiki_secret_key_change_in_production';
const PROHIBITED_REGEX = new RegExp(`\\b${['PEN', 'IPU'].join('')}\\b|${['CONFIRMED', 'SCAMMER'].join('_')}`, 'i');

function signWhatsAppPayload(rawBodyString, appSecret) {
  return `sha256=${crypto.createHmac('sha256', appSecret).update(Buffer.from(rawBodyString, 'utf8')).digest('hex')}`;
}

describe('SELIDIKI v1.2 — Telegram & WhatsApp Cloud API Bots ("2 Pintu, 1 Otak")', () => {
  let tempDir;
  let testDb;
  let adminToken;
  let savedEnv;
  let outboundCalls;
  let liveFetchSpy;

  const TG_TOKEN = '123456:test-telegram-bot-token';
  const TG_SECRET = 'telegram-webhook-secret-2026-xyz';
  const WA_TOKEN = 'wa-cloud-access-token-test';
  const WA_PHONE_ID = '998877665544332';
  const WA_VERIFY = 'wa-verify-token-selidiki';
  const WA_APP_SECRET = 'wa-meta-app-secret-2026';

  beforeAll(() => {
    savedEnv = { ...process.env };
    adminToken = jwt.sign({ uid: 'bot-admin-tester', role: 'admin' }, JWT_SECRET, { expiresIn: '10m' });
    liveFetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(() => {
      throw new Error('Unexpected real outbound HTTP call during npm test!');
    });
  });

  beforeEach(async () => {
    outboundCalls = [];
    BotTransportService.setFetchImpl(async (url, init) => {
      outboundCalls.push({
        url,
        method: init?.method,
        headers: init?.headers,
        body: init?.body ? JSON.parse(init.body) : null,
      });
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true }),
      };
    });

    process.env.ENTITY_HMAC_SECRET = '0123456789abcdef0123456789abcdef';
    process.env.PUBLIC_SITE_URL = 'https://selidiki-check.vercel.app';
    process.env.TELEGRAM_BOT_TOKEN = TG_TOKEN;
    process.env.TELEGRAM_WEBHOOK_SECRET = TG_SECRET;
    process.env.TELEGRAM_MONTHLY_LIMIT = '100';
    process.env.WHATSAPP_ACCESS_TOKEN = WA_TOKEN;
    process.env.WHATSAPP_PHONE_NUMBER_ID = WA_PHONE_ID;
    process.env.WHATSAPP_VERIFY_TOKEN = WA_VERIFY;
    process.env.WHATSAPP_APP_SECRET = WA_APP_SECRET;
    process.env.WHATSAPP_FREE_MONTHLY_LIMIT = '5';
    process.env.WEBHOOK_RATE_LIMIT_MAX = '1000';
    process.env.API_RATE_LIMIT_MAX = '1000';

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'selidiki-bots-'));
    testDb = knexFactory.createKnexInstance(path.join(tempDir, 'bots.sqlite'));
    repositories.setDatabase(testDb);
    await repositories.ensureSchema();
  });

  afterEach(async () => {
    await new Promise((resolve) => setImmediate(resolve));
    await testDb?.raw('SELECT 1').catch(() => {});
    BotTransportService.resetFetchImpl();
    repositories.setDatabase(null);
    await testDb?.destroy();
    if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
    for (const key of Object.keys(process.env)) {
      if (!(key in savedEnv)) delete process.env[key];
    }
    Object.assign(process.env, savedEnv);
  });

  afterAll(async () => {
    liveFetchSpy.mockRestore();
    await knexFactory.destroy().catch(() => {});
  });

  describe('Telegram Bot Webhook (POST /api/v1/webhooks/telegram)', () => {
    test('returns 503 when TELEGRAM_BOT_TOKEN is unset and 401 on invalid secret token', async () => {
      delete process.env.TELEGRAM_BOT_TOKEN;
      const disabled = await request(app)
        .post('/api/v1/webhooks/telegram')
        .send({ update_id: 1, message: { chat: { id: 1001 }, text: '/start' } });
      expect(disabled.status).toBe(503);
      expect(disabled.body.error).toBe('BOT_CHANNEL_DISABLED');

      process.env.TELEGRAM_BOT_TOKEN = TG_TOKEN;
      const missingSecret = await request(app)
        .post('/api/v1/webhooks/telegram')
        .send({ update_id: 2, message: { chat: { id: 1001 }, text: '/start' } });
      expect(missingSecret.status).toBe(401);

      const wrongSecret = await request(app)
        .post('/api/v1/webhooks/telegram')
        .set('X-Telegram-Bot-Api-Secret-Token', 'wrong-secret')
        .send({ update_id: 3, message: { chat: { id: 1001 }, text: '/start' } });
      expect(wrongSecret.status).toBe(401);
      expect(outboundCalls).toHaveLength(0);
    });

    test('handles /start help, direct phone, direct BCA bank check, forwarded scam chat, duplicate update_id, and unsupported media', async () => {
      // Seed an approved risky entity for +6281100000001
      const submitted = await ReportService.submitReport({
        entityType: 'PHONE',
        value: '+6281100000001',
        category: 'apk_malware',
        province: 'DKI Jakarta',
        description: 'Laporan uji sintetis untuk bot.',
        reporterId: 'bot-seed-reporter-1',
      });
      await ReportService.moderateReport(submitted.reportId, {
        status: 'APPROVED',
        moderatorId: 'admin-bot-test',
        scoreDelta: 75,
        note: 'Terverifikasi uji',
      });

      const sendTg = (payload) =>
        request(app)
          .post('/api/v1/webhooks/telegram')
          .set('X-Telegram-Bot-Api-Secret-Token', TG_SECRET)
          .send(payload);

      // 1. /start greeting -> HELP (0 billable quota)
      const helpRes = await sendTg({
        update_id: 1001,
        message: { message_id: 1, chat: { id: 777001 }, from: { id: 9988776655 }, text: '/start' },
      });
      expect(helpRes.status).toBe(200);
      expect(helpRes.body).toEqual({ ok: true, duplicate: false, actionType: 'HELP' });
      expect(outboundCalls).toHaveLength(1);
      expect(outboundCalls[0].url).toContain(`/bot${TG_TOKEN}/sendMessage`);
      expect(outboundCalls[0].body.disable_web_page_preview).toBe(true);
      expect(outboundCalls[0].body.text).toContain('081234567890');
      expect(outboundCalls[0].body.text).toContain('BCA 1234567890');
      expect(outboundCalls[0].body.text).toContain('https://selidiki-check.vercel.app/check');
      expect(outboundCalls[0].body.text).toContain('https://selidiki-check.vercel.app/modus');

      // 2. Direct phone lookup -> ENTITY_CHECK (RISIKO_TINGGI from approved report)
      const phoneRes = await sendTg({
        update_id: 1002,
        message: { message_id: 2, chat: { id: 777001 }, from: { id: 9988776655 }, text: '0811-0000-0001' },
      });
      expect(phoneRes.status).toBe(200);
      expect(phoneRes.body).toEqual({ ok: true, duplicate: false, actionType: 'ENTITY_CHECK' });
      const phoneReply = outboundCalls[1].body.text;
      expect(phoneReply).toContain('+62811****0001');
      expect(phoneReply).toContain('RISIKO_TINGGI');
      expect(phoneReply).toContain('bukan vonis hukum');
      expect(phoneReply).toContain('https://selidiki-check.vercel.app/sanggah');

      // 3. Direct bank check -> BCA 1234567890 -> ENTITY_CHECK
      const bankRes = await sendTg({
        update_id: 1003,
        message: { message_id: 3, chat: { id: 777001 }, from: { id: 9988776655 }, text: 'BCA 1234567890' },
      });
      expect(bankRes.status).toBe(200);
      expect(bankRes.body).toEqual({ ok: true, duplicate: false, actionType: 'ENTITY_CHECK' });
      const bankReply = outboundCalls[2].body.text;
      expect(bankReply).toContain('BCA ****7890');
      expect(bankReply).toContain('BELUM_ADA_LAPORAN');

      // 4. Forwarded scam .APK + DP chat with embedded phone & bank -> ONE combined reply
      const scamRes = await sendTg({
        update_id: 1004,
        message: {
          message_id: 4,
          chat: { id: 777001 },
          from: { id: 9988776655 },
          text: 'Undangan nikah terlampir undangan.apk. Wajib DP dulu, tidak bisa COD. Transfer BCA 0000000007 atau WA +6281100000001.',
        },
      });
      expect(scamRes.status).toBe(200);
      expect(scamRes.body).toEqual({ ok: true, duplicate: false, actionType: 'SCAM_ANALYZE' });
      expect(outboundCalls).toHaveLength(4);
      const scamReply = outboundCalls[3].body.text;
      expect(scamReply).toContain('RISIKO_TINGGI');
      expect(scamReply).toContain('.APK');
      expect(scamReply).toContain('BCA ****0007');
      expect(scamReply).toContain('+62811****0001');

      // 5. Duplicate update_id retry -> ignored cleanly (still 4 outbound calls)
      const dupRes = await sendTg({
        update_id: 1004,
        message: {
          message_id: 4,
          chat: { id: 777001 },
          from: { id: 9988776655 },
          text: 'Undangan nikah terlampir undangan.apk.',
        },
      });
      expect(dupRes.status).toBe(200);
      expect(dupRes.body).toEqual({ ok: true, duplicate: true, actionType: null });
      expect(outboundCalls).toHaveLength(4);

      // 6. Unsupported media (photo without caption) -> polite reply, 0 billable quota
      const mediaRes = await sendTg({
        update_id: 1005,
        message: {
          message_id: 5,
          chat: { id: 777001 },
          from: { id: 9988776655 },
          photo: [{ file_id: 'abc123' }],
        },
      });
      expect(mediaRes.status).toBe(200);
      expect(mediaRes.body).toEqual({ ok: true, duplicate: false, actionType: 'HELP' });
      expect(outboundCalls).toHaveLength(5);
      expect(outboundCalls[4].body.text).toContain('hanya memproses pesan teks');

      // 7. Non-text / non-message update ignored cleanly
      const ignoredRes = await sendTg({ update_id: 1006, my_chat_member: { chat: { id: 777001 } } });
      expect(ignoredRes.status).toBe(200);
      expect(ignoredRes.body).toEqual({ ok: true, ignored: true });
      expect(outboundCalls).toHaveLength(5);

      // Non-definitive safety & length invariant across every reply
      for (const call of outboundCalls) {
        expect(call.body.text.length).toBeLessThanOrEqual(1200);
        expect(PROHIBITED_REGEX.test(call.body.text)).toBe(false);
      }

      // UU PDP minimization proof: raw Telegram user/chat ID NEVER stored in SQLite
      const usageRows = await testDb('bot_usage_logs').select('*');
      const eventRows = await testDb('bot_processed_events').select('*');
      const dumped = JSON.stringify({ usageRows, eventRows });
      expect(dumped).not.toContain('9988776655');
      expect(dumped).not.toContain('777001');
      expect(usageRows.every((r) => /^[a-f0-9]{64}$/.test(r.sender_hash))).toBe(true);
    });
  });

  describe('WhatsApp Cloud API Webhook (GET/POST /api/v1/webhooks/whatsapp)', () => {
    test('verifies GET hub challenge (200 valid, 403 invalid)', async () => {
      const okRes = await request(app)
        .get('/api/v1/webhooks/whatsapp')
        .query({
          'hub.mode': 'subscribe',
          'hub.verify_token': WA_VERIFY,
          'hub.challenge': 'challenge-987654321',
        });
      expect(okRes.status).toBe(200);
      expect(okRes.text).toBe('challenge-987654321');

      const badRes = await request(app)
        .get('/api/v1/webhooks/whatsapp')
        .query({
          'hub.mode': 'subscribe',
          'hub.verify_token': 'wrong-token',
          'hub.challenge': 'challenge-987654321',
        });
      expect(badRes.status).toBe(403);
    });

    test('enforces X-Hub-Signature-256 HMAC, ignores status receipts, enforces free monthly quota, deduplicates message.id, and hashes phones', async () => {
      process.env.WHATSAPP_FREE_MONTHLY_LIMIT = '2';
      const waPhone = '6281234569999';

      const makeWaBody = (messages, statuses = null) =>
        JSON.stringify({
          object: 'whatsapp_business_account',
          entry: [
            {
              id: 'entry-1',
              changes: [
                {
                  field: 'messages',
                  value: { metadata: { phone_number_id: WA_PHONE_ID }, ...(statuses ? { statuses } : {
                    messages: messages.map(msg => ({ timestamp: String(Math.floor(Date.now() / 1000)), ...msg })),
                  }) },
                },
              ],
            },
          ],
        });

      const sendWa = async (rawJson, sigOverride = undefined) => {
        const sig = sigOverride !== undefined ? sigOverride : signWhatsAppPayload(rawJson, WA_APP_SECRET);
        const req = request(app)
          .post('/api/v1/webhooks/whatsapp')
          .set('Content-Type', 'application/json');
        if (sig !== null) req.set('X-Hub-Signature-256', sig);
        const response = await req.send(rawJson);
        await WhatsAppWebhook.drain();
        return response;
      };

      // 1. Missing or tampered HMAC signature -> 401
      const sampleBody = makeWaBody([
        { id: 'wamid.sigfail', from: waPhone, type: 'text', text: { body: '081234567890' } },
      ]);
      expect((await sendWa(sampleBody, null)).status).toBe(401);
      expect((await sendWa(sampleBody, 'sha256=deadbeef')).status).toBe(401);
      expect(outboundCalls).toHaveLength(0);

      // 2. Status receipt payload -> 200 ignored, 0 outbound calls
      const statusBody = makeWaBody(null, [{ id: 'wamid.st1', status: 'delivered' }]);
      const statusRes = await sendWa(statusBody);
      expect(statusRes.status).toBe(200);
      expect(statusRes.body).toEqual({ ok: true, ignored: true });
      expect(outboundCalls).toHaveLength(0);

      // 3. /help does NOT consume monthly quota
      const helpBody = makeWaBody([
        { id: 'wamid.help1', from: waPhone, type: 'text', text: { body: '/help' } },
      ]);
      expect((await sendWa(helpBody)).status).toBe(200);
      expect(outboundCalls).toHaveLength(1);
      expect(outboundCalls[0].url).toContain(`/v25.0/${WA_PHONE_ID}/messages`);
      expect(outboundCalls[0].body.messaging_product).toBe('whatsapp');
      expect(outboundCalls[0].body.text.preview_url).toBe(false);

      // 4. Unsupported audio media -> polite reply, 0 billable quota
      const audioBody = makeWaBody([
        { id: 'wamid.audio1', from: waPhone, type: 'audio', audio: { id: 'aud-1' } },
      ]);
      expect((await sendWa(audioBody)).status).toBe(200);
      expect(outboundCalls).toHaveLength(2);
      expect(outboundCalls[1].body.text.body).toContain('hanya memproses pesan teks');

      // 5. Check #1 -> succeeds, remaining 1/2
      const check1 = makeWaBody([
        { id: 'wamid.c1', from: waPhone, type: 'text', text: { body: '081234567890' } },
      ]);
      expect((await sendWa(check1)).status).toBe(200);
      expect(outboundCalls).toHaveLength(3);
      expect(outboundCalls[2].body.text.body).toContain('Belum ada laporan tercatat — tetap waspada');
      expect(outboundCalls[2].body.text.body).not.toContain('081234567890');

      // 6. Duplicate wamid.c1 retry -> ignored cleanly, no re-reply & no double quota
      const dupRes = await sendWa(check1);
      expect(dupRes.status).toBe(200);
      expect(dupRes.body).toEqual({ ok: true });
      expect(outboundCalls).toHaveLength(3);

      // 7. Check #2 -> succeeds, remaining 0/2
      const check2 = makeWaBody([
        { id: 'wamid.c2', from: waPhone, type: 'text', text: { body: 'DANA 08123456789' } },
      ]);
      expect((await sendWa(check2)).status).toBe(200);
      expect(outboundCalls).toHaveLength(4);
      expect(outboundCalls[3].body.text.body).toContain('Skor: 0/100');
      expect(outboundCalls[3].body.text.body).not.toContain('08123456789');

      // 8. Check #3 -> exceeds quota (2/2) -> friendly quota-limit message pointing to PWA & /developers
      const check3 = makeWaBody([
        { id: 'wamid.c3', from: waPhone, type: 'text', text: { body: 'BCA 1234567890' } },
      ]);
      expect((await sendWa(check3)).status).toBe(200);
      expect(outboundCalls).toHaveLength(5);
      const blockedReply = outboundCalls[4].body.text.body;
      expect(blockedReply).toContain('Kuota gratis SELIDIKI Bot WhatsApp');
      expect(blockedReply).toContain('https://selidiki-check.vercel.app/check');
      expect(blockedReply).toContain('https://selidiki-check.vercel.app/developers');

      // Non-definitive safety & length invariant across every WA reply
      for (const call of outboundCalls) {
        const msgText = call.body.text.body;
        expect(msgText.length).toBeLessThanOrEqual(1200);
        expect(PROHIBITED_REGEX.test(msgText)).toBe(false);
      }

      // UU PDP minimization proof: raw WhatsApp phone number NEVER appears in SQLite
      const usageRows = await testDb('bot_usage_logs').select('*');
      const eventRows = await testDb('bot_processed_events').select('*');
      const dumped = JSON.stringify({ usageRows, eventRows });
      expect(dumped).not.toContain(waPhone);

      // 9. Verify GET /api/v1/admin/metrics accurately includes botStats
      const metricsRes = await request(app)
        .get('/api/v1/admin/metrics')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(metricsRes.status).toBe(200);
      expect(metricsRes.body.botStats).toEqual({
        totalThisMonth: 2,
        telegramThisMonth: 0,
        whatsappThisMonth: 2,
        quotaBlockedThisMonth: 1,
      });
    });

    test('returns 503 when WhatsApp credentials are unset', async () => {
      delete process.env.WHATSAPP_ACCESS_TOKEN;
      const res = await request(app).post('/api/v1/webhooks/whatsapp').send({});
      expect(res.status).toBe(503);
      expect(res.body.error).toBe('BOT_CHANNEL_DISABLED');
    });
  });

  describe('Health flags, verifyProdEnv & Telegram setup helper', () => {
    test('GET /health reflects telegramBotEnabled and whatsappBotEnabled accurately', async () => {
      const enabledRes = await request(app).get('/health');
      expect(enabledRes.status).toBe(200);
      expect(enabledRes.body.telegramBotEnabled).toBe(true);
      expect(enabledRes.body.whatsappBotEnabled).toBe(true);

      delete process.env.TELEGRAM_BOT_TOKEN;
      delete process.env.WHATSAPP_ACCESS_TOKEN;
      const disabledRes = await request(app).get('/health');
      expect(disabledRes.status).toBe(200);
      expect(disabledRes.body.telegramBotEnabled).toBe(false);
      expect(disabledRes.body.whatsappBotEnabled).toBe(false);
    });

    test('verifyProdEnv allows missing bot vars, but fails fast on partial bot configuration', () => {
      const base = {
        ENTITY_HMAC_SECRET: '0123456789abcdef0123456789abcdef',
        JWT_SECRET: 'jwt-secret-prod',
        CORS_ORIGIN: 'https://selidiki-check.vercel.app',
        PILOT_API_KEYS: 'pilot-key-1',
      };

      expect(() => verifyProdEnv(base, { warn: false })).not.toThrow();

      expect(() =>
        verifyProdEnv({ ...base, TELEGRAM_BOT_TOKEN: 'tg-tok' }, { warn: false })
      ).toThrow(/TELEGRAM_WEBHOOK_SECRET/);

      expect(() =>
        verifyProdEnv(
          { ...base, TELEGRAM_BOT_TOKEN: 'tg-tok', TELEGRAM_WEBHOOK_SECRET: 'tg-sec-1234567890' },
          { warn: false }
        )
      ).not.toThrow();

      expect(() =>
        verifyProdEnv({ ...base, WHATSAPP_ACCESS_TOKEN: 'wa-tok' }, { warn: false })
      ).toThrow(/WHATSAPP_APP_SECRET/);

      expect(() =>
        verifyProdEnv(
          {
            ...base,
            WHATSAPP_ACCESS_TOKEN: 'wa-tok',
            WHATSAPP_APP_SECRET: 'wa-sec',
            WHATSAPP_VERIFY_TOKEN: 'wa-ver',
            WHATSAPP_PHONE_NUMBER_ID: '12345',
          },
          { warn: false }
        )
      ).not.toThrow();
    });

    test('registerTelegramWebhook sends expected setWebhook payload via injected fetch', async () => {
      const calls = [];
      const result = await registerTelegramWebhook(
        {
          TELEGRAM_BOT_TOKEN: TG_TOKEN,
          TELEGRAM_WEBHOOK_SECRET: TG_SECRET,
          API_PUBLIC_URL: 'https://selidiki-api-id.fly.dev/',
        },
        async (url, init) => {
          calls.push({ url, body: JSON.parse(init.body) });
          return { ok: true, status: 200, json: async () => ({ ok: true, description: 'Webhook was set' }) };
        }
      );

      expect(result).toEqual({
        ok: true,
        webhookUrl: 'https://selidiki-api-id.fly.dev/api/v1/webhooks/telegram',
        description: 'Webhook was set',
      });
      expect(calls).toHaveLength(1);
      expect(calls[0].body.secret_token).toBe(TG_SECRET);
      expect(liveFetchSpy).not.toHaveBeenCalled();
    });
  });
});
