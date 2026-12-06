const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const request = require('supertest');
const express = require('express');
const app = require('../server');
const { createKnexInstance } = require('../db/knex');
const repositories = require('../repositories');
const queue = require('../services/whatsappWebhookService');
const transport = require('../services/botTransportService');
const Feed = require('../services/threatFeedSyncService');
const Bank = require('../services/bankValidationService');
const Normalizer = require('../utils/entityNormalizer');

const endpoint = '/api/v1/webhooks/whatsapp';
const config = {
  WHATSAPP_ACCESS_TOKEN: 'graph-test-canary', WHATSAPP_PHONE_NUMBER_ID: '12345',
  WHATSAPP_VERIFY_TOKEN: 'challenge-test-canary', WHATSAPP_APP_SECRET: 'signature-test-canary',
  SELIDIKI_INTERNAL_API_KEY: 'internal-test-canary', NEXT_PUBLIC_WA_BOT_NUMBER: '6281299900000',
  WHATSAPP_FREE_MONTHLY_LIMIT: '50', ENTITY_HMAC_SECRET: '0123456789abcdef0123456789abcdef',
  BOT_DAILY_QUOTA_MAX: '50', API_RATE_LIMIT_MAX: '5000', WEBHOOK_RATE_LIMIT_MAX: '5000',
};
const sender = '6281299911111';
const fakePhish = 'https://phish.example.test/login';
const received = (id, body, extra = {}) => ({ id: `wamid.${id}`, from: sender,
  timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body }, ...extra });
const payload = (messages, phone = config.WHATSAPP_PHONE_NUMBER_ID) => JSON.stringify({
  object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: phone }, messages } }] }],
}, null, 2);
const signature = (raw) => `sha256=${crypto.createHmac('sha256', config.WHATSAPP_APP_SECRET).update(raw).digest('hex')}`;
function send(raw, sig = signature(raw), server = app) {
  const req = request(server).post(endpoint).type('json');
  if (sig) req.set('X-Hub-Signature-256', sig);
  return req.send(raw);
}

let db, dir, graph, external, oldEnv;
beforeEach(async () => {
  oldEnv = { ...process.env };
  Object.assign(process.env, config);
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'selidiki-wa151-'));
  db = createKnexInstance(path.join(dir, 'wa.sqlite'));
  repositories.setDatabase(db);
  await repositories.ensureSchema();
  graph = jest.fn(async () => ({ ok: true, status: 200 }));
  external = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('External HTTP forbidden'));
  transport.setFetchImpl(graph);
});
afterEach(async () => {
  await queue.drain();
  transport.resetFetchImpl();
  const networkCalls = external.mock.calls.length;
  jest.restoreAllMocks();
  repositories.setDatabase(null);
  await db.destroy();
  fs.rmSync(dir, { force: true, recursive: true });
  process.env = oldEnv;
  expect(networkCalls).toBe(0);
});
const replies = () => graph.mock.calls.map(([, init]) => JSON.parse(init.body).text.body);

test('GET challenge accepted only for the matching token', async () => {
  const get = (token) => request(app).get(endpoint).query({ 'hub.mode': 'subscribe', 'hub.verify_token': token, 'hub.challenge': '12345' });
  const verified = await get(config.WHATSAPP_VERIFY_TOKEN);
  expect(verified.status).toBe(200);
  expect(verified.text).toBe('12345');
  expect((await get('wrong')).status).toBe(403);
});

test('signature requires exact raw bytes; rejects missing, tampered, or reserialized payloads', async () => {
  const raw = payload([received('valid', 'MENU')]);
  expect((await send(raw, null)).status).toBe(401);
  expect((await send(raw, signature(JSON.stringify(JSON.parse(raw))))).status).toBe(401);
  const withoutRawCapture = express();
  withoutRawCapture.use(express.json());
  withoutRawCapture.use('/api/v1/webhooks', require('../routes/webhooks'));
  const compact = JSON.stringify(JSON.parse(raw));
  expect((await send(compact, signature(compact), withoutRawCapture)).status).toBe(401);
  expect(graph).not.toHaveBeenCalled();
});

test('ACK arrives while Graph is held open; retries do not cause duplicate replies', async () => {
  let finish;
  graph.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const raw = payload([received('retry', 'BANTUAN')]);
  try {
    expect((await send(raw).timeout(2000)).body).toEqual({ ok: true });
    expect((await send(raw).timeout(2000)).status).toBe(200);
  } finally {
    // Allow DB work to advance to the outbound stub even if HTTP returned first.
    for (let i = 0; !finish && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 5));
    finish?.({ ok: true, status: 200 });
  }
  await queue.drain();
  expect(graph).toHaveBeenCalledTimes(1);
  expect(replies()[0].split('\n')).toHaveLength(4);
  const event = await db('bot_processed_events').first();
  expect(event.event_key).toMatch(/^WHATSAPP:[a-f0-9]{64}$/);
});

test('uses real OJK and local threat-index fixtures, local rules, and neutral private-miss replies', async () => {
  await Feed.syncOjkSatgasPasti();
  const url = Normalizer.normalizeUrlOrDomain(fakePhish);
  await repositories.threatIntelRepo.upsertThreatEntitiesBatch([{ ...url, entityType: url.type,
    normalizedDomain: url.domain, sourceName: 'phishtank', primaryCategory: 'phishing_url', riskScore: 95 }]);
  const bank = jest.spyOn(Bank, 'validateAccount');
  const lookup = jest.spyOn(require('../services/entityCheckService'), 'checkEntity');
  const checks = ['Smart Wallet', fakePhish, 'Undangan nikah terlampir undangan.apk, kirim kode OTP sekarang.', '081234567890', 'BCA 1234567890'];
  expect((await send(payload(checks.map((text, i) => received(`check.${i}`, text))))).status).toBe(200);
  await queue.drain();
  const [ojk, phish, scam, phone, account] = replies();
  expect(ojk).toMatch(/RISIKO TINGGI[\s\S]*OJK Satgas PASTI/);
  expect(phish).toMatch(/RISIKO TINGGI[\s\S]*PhishTank/);
  expect(scam).toMatch(/\.APK[\s\S]*OTP/);
  for (const risk of [ojk, phish, scam]) expect(risk).toContain('https://selidiki.id/sanggah');
  for (const neutral of [phone, account]) expect(neutral).toContain('Belum ada laporan tercatat — tetap waspada');
  expect(bank).not.toHaveBeenCalled();
  expect(lookup).toHaveBeenCalledWith(expect.objectContaining({ type: 'BANK_ACCOUNT', bankCode: 'BCA', localOnly: true }));
  expect(replies().join('\n')).not.toMatch(/081234567890|1234567890|phish\.example\.test/);
});

test('media is not fetched; expired events and other business numbers are ignored', async () => {
  const stale = received('stale', 'MENU', { timestamp: String(Math.floor(Date.now() / 1000) - 86401) });
  expect((await send(payload([stale]))).body.ignored).toBe(true);
  expect((await send(payload([received('other', 'MENU')], '67890'))).body.ignored).toBe(true);
  const media = [received('apk', '', { type: 'document', document: { filename: 'undangan.APK' } }),
    received('audio', '', { type: 'audio', audio: { id: 'opaque' } }), received('image', '', { type: 'image', image: { caption: 'Sensitive caption' } })];
  expect((await send(payload(media))).status).toBe(200);
  await queue.drain();
  const [apk, audio, image] = replies();
  expect(apk).toMatch(/RISIKO TINGGI[\s\S]*Jangan diinstal/);
  expect(audio).toMatch(/https:\/\/selidiki\.id[\s\S]*mikrofon/);
  expect(image).toMatch(/nomor HP[\s\S]*https:\/\/selidiki\.id/);
});

test('LAPOR saves only hashes and category, deduplicates, and monitor requires internal admin auth', async () => {
  const target = '081299922222';
  const message = `LAPOR ${target} minta OTP rahasia 123456`;
  expect((await send(payload([received('report1', message), received('report2', message),
    received('report3', 'LAPOR BCA 1234567890 transfer palsu'), received('report4', `LAPOR ${fakePhish}?private=123456 phishing`),
    received('report5', target)]))).status).toBe(200);
  await queue.drain();
  expect(replies()[0]).toContain('Terima kasih, laporan diterima');
  expect(replies()[1]).toContain('sudah tercatat');
  const rows = await db('fraud_reports').orderBy('id');
  expect(rows).toHaveLength(3);
  expect(rows[0]).toMatchObject({ target_hash: Normalizer.normalizePhone(target).lookupHash, status: 'PENDING', description: null });
  expect(JSON.parse(rows[0].evidence)).toEqual({ source: 'wa_bot_report' });
  const stored = JSON.stringify({ rows, entities: await db('entities'), usage: await db('bot_usage_logs') });
  for (const raw of [target, sender, '1234567890', fakePhish, 'rahasia 123456']) expect(stored).not.toContain(raw);
  const monitor = '/api/v1/admin/whatsapp/status';
  expect((await request(app).get(monitor)).status).toBe(401);
  expect((await request(app).get(monitor).set('x-internal-api-key', 'wrong')).status).toBe(403);
  const res = await request(app).get(monitor).set('x-internal-api-key', config.SELIDIKI_INTERNAL_API_KEY);
  expect(res.status).toBe(200);
  expect(res.headers['cache-control']).toBe('private, no-store');
  expect(Object.values(res.body.config)).toEqual(Array(6).fill('SET'));
  expect(res.body.metrics).toMatchObject({ events: 5, reports: 3, today: 1, month: 1 });
  expect(Date.parse(res.body.metrics.lastMessageAt)).not.toBeNaN();
  for (const val of Object.values(config).filter(x => x.length >= 5)) expect(res.text).not.toContain(val);
});

test('reserves final free slot atomically, counts help, and never sends past the cap', async () => {
  const row = { channel: 'WHATSAPP', sender_hash: 'existing', action_type: 'SEND_RESERVED', billing_period: 'test', created_at: new Date().toISOString() };
  await db.batchInsert('bot_usage_logs', Array.from({ length: 999 }, () => row), 100);
  expect((await send(payload([received('last', 'MENU'), received('over', 'HALO')]))).status).toBe(200);
  await queue.drain();
  expect(graph).toHaveBeenCalledTimes(1);
  expect((await db('bot_usage_logs').where({ action_type: 'SEND_RESERVED' }).count('* as total').first()).total).toBe(1000);
});