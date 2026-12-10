'use strict';

const request = require('supertest');
const crypto = require('node:crypto');
const { createKnexInstance } = require('../db/knex');
const { ensureSchema, setDatabase } = require('../repositories');
const AuthService = require('../services/authService');
const ReportService = require('../services/reportService');
const VerifiedEntityService = require('../services/verifiedEntityService');
const Normalizer = require('../utils/entityNormalizer');
const app = require('../server');

const password = crypto.randomBytes(24).toString('hex');
const adminEmail = 'admin@selidiki.id';
let db;
let network;
const credentials = (email) => ({ email, password });
const cookie = (response) => response.headers['set-cookie'][0].split(';')[0];
const signUp = (email) => request(app).post('/api/v1/auth/signup').send({ ...credentials(email), full_name: 'Test User' }).expect(201);
const login = (email) => request(app).post('/api/v1/auth/login').send(credentials(email)).expect(200);

beforeAll(async () => {
  network = jest.spyOn(global, 'fetch').mockImplementation(() => { throw new Error('Unexpected external network'); });
  db = createKnexInstance(':memory:');
  setDatabase(db);
  await ensureSchema();
  await VerifiedEntityService.seed();
  await AuthService.ensurePrimaryAdmin({ password, syncPassword: true });
});

afterAll(async () => {
  setDatabase();
  await db?.destroy();
  expect(network).not.toHaveBeenCalled();
  network.mockRestore();
});

test('opaque Bearer and cookie report, moderate, then delete account and unlink reports', async () => {
  const email = 'v191-user@example.test';
  const signup = await signUp(email);
  const id = signup.body.user.id;
  const bearer = `Bearer ${cookie(signup).split('=')[1]}`;
  const secondCookie = cookie(await login(email));
  const value = '000000123456';
  const body = { target_type: 'account', target: value, bank_code: 'Bank Jateng', category: 'phishing', description: `Report by ${email}` };
  const legacy = await request(app).post('/api/v1/report').set('Authorization', bearer).send(body).expect(200);
  const reportId = legacy.body.data.report_id;
  const cookieReport = { type: 'BANK_ACCOUNT', value, bankCode: 'PDJGIDJ1', category: 'phishing' };
  await request(app).post('/api/v1/reports').set('Cookie', secondCookie).send(cookieReport).expect(409);
  await request(app).post('/api/v1/reports').set('Cookie', secondCookie).send({ ...cookieReport, value: '000000123457' }).expect(201);
  const original = await db('fraud_reports').where({ id: reportId }).first();
  expect((await db('entities').where({ id: original.entity_id }).first()).risk_score).toBe(0);
  await ReportService.moderateReport(reportId, { status: 'APPROVED', moderatorId: 'qa', scoreDelta: 17 });
  await db('moderation_audit_logs').insert({ id: 'qa-account-audit', action: 'PASSWORD_CHANGED', actor_id: email,
    target_type: 'user', target_id: String(id), details: JSON.stringify({ email }), created_at: new Date().toISOString() });
  await request(app).delete('/api/v1/auth/account').set('Authorization', bearer).send({ password: 'wrong-password' }).expect(401);
  const deleted = await request(app).delete('/api/v1/auth/account').set('Authorization', bearer).send({ password }).expect(200);
  expect(deleted.headers['set-cookie'][0]).toContain('Max-Age=0');
  await request(app).get('/api/v1/auth/me').set('Cookie', secondCookie).expect(401);
  await request(app).post('/api/v1/reports').set('Authorization', bearer).send(cookieReport).expect(401);
  await request(app).post('/api/v1/auth/login').send(credentials(email)).expect(401);
  expect(await db('users').where({ id })).toHaveLength(0);
  expect(await db('user_sessions').where({ user_id: id })).toHaveLength(0);
  expect(await db('moderation_audit_logs').where({ id: 'qa-account-audit' })).toHaveLength(0);
  const retained = await db('fraud_reports').where({ id: reportId }).first();
  expect(retained).toMatchObject({ target_hash: original.target_hash, status: 'APPROVED', description: null, evidence: null, evidence_url: null, province: null });
  expect(retained.reporter_id).not.toBe(original.reporter_id);
  expect((await db('entities').where({ id: original.entity_id }).first()).risk_score).toBe(17);
});

test('protect admin; web deletion requires confirmation, origin and credentials', async () => {
  const admin = cookie(await login(adminEmail));
  const email = 'v191-web@example.test';
  await signUp(email);
  const endpoint = '/api/v1/public/account-deletion-request';
  await request(app).post('/api/v1/auth/delete-account').set('Cookie', admin).send({ password }).expect(403);
  await request(app).post(endpoint).send({ ...credentials(adminEmail), confirmed: true }).expect(403);
  await request(app).post(endpoint).send({ ...credentials(email), confirmed: true }).expect(200);
  await request(app).get('/api/v1/auth/me').set('Cookie', admin).expect(200);
});

test('all 104 BI-FAST rows have canonical lookup and published identifiers', async () => {
  const { body } = await request(app).get('/api/v1/public/banks').expect(200);
  const meta = await request(app).get('/api/v1/mobile/bootstrap-meta').expect(200);
  expect(body.total).toBe(104);
  expect(meta.body.banks).toEqual(body.items);
  expect(new Set(body.items.map((bank) => bank.lookup_code)).size).toBe(104);
  for (const bank of body.items) {
    expect(bank.can_lookup).toBe(true);
    for (const alias of [bank.code, bank.bank_bic, bank.name, bank.legal_entity_name, bank.short_name]) {
      expect(Normalizer.normalizeBankAccount('000000123456', alias).bankCode).toBe(bank.lookup_code);
    }
  }
  expect(Normalizer.normalizeBankCode('014')).toBe('BCA');
  for (const bank of ['PDJGIDJ1', 'Superbank', 'BPD Bali']) {
    await request(app).get('/api/v1/check/account').query({ bank, account: '000000123456' }).expect(200);
  }
  expect(() => Normalizer.normalizeBankAccount('12345', 'BPD Bali')).toThrow();
});