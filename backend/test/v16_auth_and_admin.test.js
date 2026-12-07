'use strict';

const express = require('express');
const request = require('supertest');
const knex = require('../db/knex');
const { ensureSchema, setDatabase } = require('../repositories');
const AuthService = require('../services/authService');
const authRoutes = require('../routes/authRoutes');
const v1HardenedRoutes = require('../routes/v1Hardened');

describe('SELIDIKI v1.6 — User Sign Up, Log In & Admin Panel (admin@selidiki.id)', () => {
  const internalKey = 'synthetic-v16-internal-key';
  const adminPassword = 'AdminStrongPassword#2026';
  let originalInternalKey;
  let originalAdminPassword;
  let originalHmacSecret;
  let db;
  let app;

  beforeAll(() => {
    originalInternalKey = process.env.SELIDIKI_INTERNAL_API_KEY;
    originalAdminPassword = process.env.ADMIN_INITIAL_PASSWORD;
    originalHmacSecret = process.env.ENTITY_HMAC_SECRET;
  });

  beforeEach(async () => {
    process.env.SELIDIKI_INTERNAL_API_KEY = internalKey;
    process.env.ADMIN_INITIAL_PASSWORD = adminPassword;
    process.env.ENTITY_HMAC_SECRET = 'test-hmac-secret-v16-32-chars-minimum';

    db = knex.createKnexInstance(':memory:');
    setDatabase(db);
    await ensureSchema();
    await AuthService.ensurePrimaryAdmin({ password: adminPassword, syncPassword: true });

    app = express();
    app.use(express.json());
    app.use('/api/v1', authRoutes);
    app.use('/api/v1', v1HardenedRoutes);
    app.use((err, _req, res, _next) => {
      const status = err?.statusCode || err?.status || 500;
      res.status(status).json({
        error: err?.code || 'INTERNAL_SERVER_ERROR',
        message: err?.message || 'Error',
        statusCode: status,
      });
    });
  });

  afterEach(async () => {
    setDatabase();
    await db.destroy();
  });

  afterAll(async () => {
    if (originalInternalKey === undefined) delete process.env.SELIDIKI_INTERNAL_API_KEY;
    else process.env.SELIDIKI_INTERNAL_API_KEY = originalInternalKey;
    if (originalAdminPassword === undefined) delete process.env.ADMIN_INITIAL_PASSWORD;
    else process.env.ADMIN_INITIAL_PASSWORD = originalAdminPassword;
    if (originalHmacSecret === undefined) delete process.env.ENTITY_HMAC_SECRET;
    else process.env.ENTITY_HMAC_SECRET = originalHmacSecret;
    await knex.destroy().catch(() => {});
  });

  function extractCookie(res) {
    const raw = res.headers['set-cookie'];
    expect(Array.isArray(raw) ? raw.length : raw).toBeTruthy();
    const header = Array.isArray(raw) ? raw[0] : raw;
    expect(header).toContain('HttpOnly');
    expect(header).toContain('SameSite=Lax');
    return header.split(';')[0];
  }

  test('signup succeeds, stores scrypt hash, sets HttpOnly cookie, rejects duplicates (409) and invalid input (400)', async () => {
    const res = await request(app)
      .post('/api/v1/auth/signup')
      .send({
        email: '  Budi.Santoso@Example.ID ',
        full_name: 'Budi Santoso',
        password: 'PasswordKuat123!',
        role: 'admin', // Must be ignored; signup always assigns 'user'
      })
      .expect(201);

    expect(res.body.authenticated).toBe(true);
    expect(res.body.role).toBe('user');
    expect(res.body.user).toMatchObject({
      email: 'budi.santoso@example.id',
      full_name: 'Budi Santoso',
      role: 'user',
      status: 'active',
    });
    expect(res.body.user).not.toHaveProperty('password_hash');

    const cookie = extractCookie(res);
    expect(cookie).toMatch(/^selidiki_session=/);

    const dbRow = await db('users').where({ email: 'budi.santoso@example.id' }).first();
    expect(dbRow).toBeDefined();
    expect(dbRow.password_hash).toMatch(/^scrypt\$16384\$8\$1\$[a-f0-9]{32}\$[a-f0-9]{128}$/);
    expect(dbRow.password_hash).not.toContain('PasswordKuat123!');

    // Duplicate email (case-insensitive) -> 409
    await request(app)
      .post('/api/v1/auth/signup')
      .send({
        email: 'BUDI.SANTOSO@example.id',
        full_name: 'Budi Duplikat',
        password: 'PasswordKuat123!',
      })
      .expect(409);

    // Primary admin email cannot be hijacked via signup -> 409
    await request(app)
      .post('/api/v1/auth/signup')
      .send({
        email: 'admin@selidiki.id',
        full_name: 'Fake Admin',
        password: 'PasswordKuat123!',
      })
      .expect(409);

    // Invalid inputs -> 400
    await request(app)
      .post('/api/v1/auth/signup')
      .send({ email: 'bukan-email', full_name: 'Budi', password: 'PasswordKuat123!' })
      .expect(400);
    await request(app)
      .post('/api/v1/auth/signup')
      .send({ email: 'valid@example.id', full_name: 'Budi', password: 'short' })
      .expect(400);
    await request(app)
      .post('/api/v1/auth/signup')
      .send({ email: 'valid2@example.id', full_name: 'A', password: 'PasswordKuat123!' })
      .expect(400);
  });

  test('login works for regular user and admin@selidiki.id, rejects wrong password (401), /me and logout work', async () => {
    await request(app)
      .post('/api/v1/auth/signup')
      .send({
        email: 'sari@example.id',
        full_name: 'Sari Dewi',
        password: 'RahasiaUser123!',
      })
      .expect(201);

    await request(app).get('/api/v1/auth/me').expect(401);

    // Wrong password -> 401
    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'sari@example.id', password: 'SalahPassword123' })
      .expect(401);

    // Unknown user -> 401
    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'tidakada@example.id', password: 'SalahPassword123' })
      .expect(401);

    // Regular user login -> 200
    const userLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'sari@example.id', password: 'RahasiaUser123!' })
      .expect(200);
    expect(userLogin.body.role).toBe('user');
    expect(userLogin.body.user.last_login_at).toBeTruthy();
    const userCookie = extractCookie(userLogin);

    const meRes = await request(app).get('/api/v1/auth/me').set('Cookie', userCookie).expect(200);
    expect(meRes.body.user).toMatchObject({
      email: 'sari@example.id',
      full_name: 'Sari Dewi',
      role: 'user',
    });
    expect(meRes.body.user).not.toHaveProperty('password_hash');

    // Logout revokes session
    const logoutRes = await request(app).post('/api/v1/auth/logout').set('Cookie', userCookie).expect(200);
    expect(logoutRes.body.authenticated).toBe(false);
    await request(app).get('/api/v1/auth/me').set('Cookie', userCookie).expect(401);

    // Primary admin login -> 200
    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@selidiki.id', password: adminPassword })
      .expect(200);
    expect(adminLogin.body.role).toBe('admin');
    expect(adminLogin.body.user.email).toBe('admin@selidiki.id');
    const adminCookie = extractCookie(adminLogin);

    const adminMe = await request(app).get('/api/v1/auth/me').set('Cookie', adminCookie).expect(200);
    expect(adminMe.body.role).toBe('admin');
  });

  test('admin endpoints block regular users (403), allow admin@selidiki.id and internal key, protect primary admin, and revoke suspended sessions', async () => {
    const userSignup = await request(app)
      .post('/api/v1/auth/signup')
      .send({
        email: 'pengguna@example.id',
        full_name: 'Pengguna Biasa',
        password: 'UserPass1234!',
      })
      .expect(201);
    const userId = userSignup.body.user.id;
    const userCookie = extractCookie(userSignup);

    // Unauthenticated -> 401
    await request(app).get('/api/v1/admin/users').expect(401);

    // Regular user -> 403
    await request(app).get('/api/v1/admin/users').set('Cookie', userCookie).expect(403);
    await request(app)
      .patch(`/api/v1/admin/users/${userId}`)
      .set('Cookie', userCookie)
      .send({ status: 'suspended' })
      .expect(403);
    await request(app).get('/api/v1/admin/reports').set('Cookie', userCookie).expect(403);

    // Wrong internal key -> 403
    await request(app)
      .get('/api/v1/admin/users')
      .set('x-internal-api-key', 'wrong-key')
      .expect(403);

    // Valid internal key -> 200
    await request(app)
      .get('/api/v1/admin/users')
      .set('x-internal-api-key', internalKey)
      .expect(200);

    // Login as admin@selidiki.id -> 200 and no password_hash exposed
    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@selidiki.id', password: adminPassword })
      .expect(200);
    const adminCookie = extractCookie(adminLogin);

    const listRes = await request(app).get('/api/v1/admin/users').set('Cookie', adminCookie).expect(200);
    expect(listRes.body.summary.total).toBe(2);
    expect(listRes.body.summary.admins).toBe(1);
    expect(listRes.body.users).toHaveLength(2);
    for (const u of listRes.body.users) {
      expect(u).not.toHaveProperty('password_hash');
    }

    // Cannot downgrade or suspend admin@selidiki.id -> 400
    const primaryAdmin = listRes.body.users.find((u) => u.email === 'admin@selidiki.id');
    await request(app)
      .patch(`/api/v1/admin/users/${primaryAdmin.id}`)
      .set('Cookie', adminCookie)
      .send({ role: 'user' })
      .expect(400);
    await request(app)
      .patch(`/api/v1/admin/users/${primaryAdmin.id}`)
      .set('Cookie', adminCookie)
      .send({ status: 'suspended' })
      .expect(400);

    // Admin can suspend regular user; active user session is revoked immediately and login is blocked (403)
    const suspendRes = await request(app)
      .patch(`/api/v1/admin/users/${userId}`)
      .set('Cookie', adminCookie)
      .send({ status: 'suspended' })
      .expect(200);
    expect(suspendRes.body.user.status).toBe('suspended');

    await request(app).get('/api/v1/auth/me').set('Cookie', userCookie).expect(401);
    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'pengguna@example.id', password: 'UserPass1234!' })
      .expect(403);

    // Admin can also view existing admin routes (e.g. /admin/reports)
    await request(app).get('/api/v1/admin/reports').set('Cookie', adminCookie).expect(200);
  });

  test('change-password enforces 12-char minimum for admin, revokes old sessions, rotates cookie, and trust-proxy emits Secure cookie', async () => {
    app.set('trust proxy', 1);

    await request(app).post('/api/v1/auth/change-password').send({
      currentPassword: adminPassword,
      newPassword: 'NewAdminPassword#2026',
    }).expect(401);

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-Proto', 'https')
      .send({ email: 'admin@selidiki.id', password: adminPassword })
      .expect(200);

    const setCookieHeader = Array.isArray(loginRes.headers['set-cookie'])
      ? loginRes.headers['set-cookie'][0]
      : loginRes.headers['set-cookie'];
    expect(setCookieHeader).toContain('HttpOnly');
    expect(setCookieHeader).toContain('SameSite=Lax');
    expect(setCookieHeader).toContain('Secure');

    const oldCookie = setCookieHeader.split(';')[0];

    // Wrong currentPassword -> 401
    await request(app)
      .post('/api/v1/auth/change-password')
      .set('Cookie', oldCookie)
      .send({ currentPassword: 'WrongCurrentPassword', newPassword: 'NewAdminPassword#2026' })
      .expect(401);

    // Admin newPassword < 12 chars -> 400
    await request(app)
      .post('/api/v1/auth/change-password')
      .set('Cookie', oldCookie)
      .send({ currentPassword: adminPassword, newPassword: 'TooShort11!' })
      .expect(400);

    // Same password -> 400
    await request(app)
      .post('/api/v1/auth/change-password')
      .set('Cookie', oldCookie)
      .send({ currentPassword: adminPassword, newPassword: adminPassword })
      .expect(400);

    // Valid change -> 200, rotates cookie, revokes old cookie
    const newAdminPassword = 'UpdatedAdminPassword#2026';
    const changeRes = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Cookie', oldCookie)
      .set('X-Forwarded-Proto', 'https')
      .send({ currentPassword: adminPassword, newPassword: newAdminPassword })
      .expect(200);
    expect(changeRes.body.ok).toBe(true);
    const rotatedCookie = extractCookie(changeRes);
    expect(rotatedCookie).not.toBe(oldCookie);

    await request(app).get('/api/v1/auth/me').set('Cookie', oldCookie).expect(401);
    await request(app).get('/api/v1/auth/me').set('Cookie', rotatedCookie).expect(200);

    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@selidiki.id', password: adminPassword })
      .expect(401);

    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@selidiki.id', password: newAdminPassword })
      .expect(200);

    // ensurePrimaryAdmin with syncPassword revokes active sessions
    await AuthService.ensurePrimaryAdmin({ password: 'CliResetAdminPassword#2026', syncPassword: true });
    await request(app).get('/api/v1/auth/me').set('Cookie', rotatedCookie).expect(401);
  });
});
