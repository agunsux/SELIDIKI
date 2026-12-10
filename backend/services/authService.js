'use strict';

const crypto = require('node:crypto');
const { computeScopedHash } = require('../utils/entityNormalizer');
const { authRepo, moderationAuditRepo } = require('../repositories');
const {
  PRIMARY_ADMIN_EMAIL,
  SESSION_TTL_SECONDS,
  hashPassword,
  verifyPassword,
  generateSessionToken,
  hashSessionToken,
} = require('../utils/passwordAuth');
const {
  ValidationError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
} = require('../utils/errors');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DUMMY_PASSWORD_HASH = hashPassword('selidiki-timing-oracle-dummy-password');

function normalizeEmail(rawEmail) {
  if (typeof rawEmail !== 'string') {
    throw new ValidationError('Email wajib diisi.', 'INVALID_EMAIL');
  }
  const normalized = rawEmail.trim().toLowerCase();
  if (!normalized || normalized.length > 254 || !EMAIL_REGEX.test(normalized)) {
    throw new ValidationError('Format email tidak valid.', 'INVALID_EMAIL');
  }
  return normalized;
}

function validateFullName(rawName) {
  if (typeof rawName !== 'string') {
    throw new ValidationError('Nama lengkap wajib diisi.', 'INVALID_NAME');
  }
  const trimmed = rawName.trim();
  if (trimmed.length < 2 || trimmed.length > 120) {
    throw new ValidationError('Nama lengkap harus antara 2 hingga 120 karakter.', 'INVALID_NAME');
  }
  return trimmed;
}

function validatePassword(rawPassword) {
  if (typeof rawPassword !== 'string' || rawPassword.length < 8 || rawPassword.length > 128) {
    throw new ValidationError('Kata sandi harus terdiri dari 8 hingga 128 karakter.', 'INVALID_PASSWORD');
  }
  return rawPassword;
}

function sanitizeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    full_name: row.full_name,
    role: row.role,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
    last_login_at: row.last_login_at ?? null,
  };
}

async function createSessionForUser(user) {
  const nowDate = new Date();
  const now = nowDate.toISOString();
  const expiresAt = new Date(nowDate.getTime() + SESSION_TTL_SECONDS * 1000).toISOString();
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);

  await authRepo.createSession({
    user_id: user.id,
    token_hash: tokenHash,
    expires_at: expiresAt,
    now,
  });

  const updatedUser = await authRepo.touchLastLogin(user.id, now);
  return {
    user: sanitizeUser(updatedUser || user),
    token,
    expiresAt,
  };
}

async function ensurePrimaryAdmin({ password, syncPassword = false } = {}) {
  const now = new Date().toISOString();
  const configuredPassword =
    (typeof password === 'string' && password.trim()) ||
    (typeof process.env.ADMIN_INITIAL_PASSWORD === 'string' && process.env.ADMIN_INITIAL_PASSWORD.trim()) ||
    '';

  const existing = await authRepo.findUserByEmail(PRIMARY_ADMIN_EMAIL);
  if (!existing) {
    const initialSecret = configuredPassword || crypto.randomBytes(24).toString('base64url');
    const created = await authRepo.createUser({
      email: PRIMARY_ADMIN_EMAIL,
      full_name: 'Administrator SELIDIKI',
      password_hash: hashPassword(initialSecret),
      role: 'admin',
      status: 'active',
      now,
    });
    return { created: true, passwordUpdated: true, user: sanitizeUser(created) };
  }

  const patch = {};
  let passwordUpdated = false;
  if (existing.role !== 'admin') patch.role = 'admin';
  if (existing.status !== 'active') patch.status = 'active';
  if (syncPassword && configuredPassword) {
    validatePassword(configuredPassword);
    patch.password_hash = hashPassword(configuredPassword);
    passwordUpdated = true;
  }

  if (Object.keys(patch).length > 0) {
    patch.updated_at = now;
    const updated = await authRepo.updateUser(existing.id, patch);
    if (passwordUpdated) {
      await authRepo.revokeSessionsByUserId(existing.id, now);
    }
    return { created: false, passwordUpdated, user: sanitizeUser(updated) };
  }

  return { created: false, passwordUpdated: false, user: sanitizeUser(existing) };
}

async function signup(payload = {}) {
  const email = normalizeEmail(payload.email);
  const fullName = validateFullName(payload.full_name ?? payload.fullName);
  const password = validatePassword(payload.password);

  await ensurePrimaryAdmin();

  const existing = await authRepo.findUserByEmail(email);
  if (existing) {
    throw new ConflictError('Email sudah terdaftar. Silakan masuk dengan akun Anda.', 'EMAIL_EXISTS');
  }

  const now = new Date().toISOString();
  const passwordHash = hashPassword(password);

  let created;
  try {
    created = await authRepo.createUser({
      email,
      full_name: fullName,
      password_hash: passwordHash,
      role: 'user',
      status: 'active',
      now,
    });
  } catch (err) {
    if (err?.code?.startsWith('SQLITE_CONSTRAINT')) {
      throw new ConflictError('Email sudah terdaftar. Silakan masuk dengan akun Anda.', 'EMAIL_EXISTS');
    }
    throw err;
  }

  return createSessionForUser(created);
}

async function login(payload = {}) {
  const email = normalizeEmail(payload.email);
  if (typeof payload.password !== 'string' || !payload.password.length || payload.password.length > 128) {
    throw new ValidationError('Kata sandi wajib diisi.', 'INVALID_PASSWORD');
  }

  if (email === PRIMARY_ADMIN_EMAIL) {
    await ensurePrimaryAdmin();
  }

  const user = await authRepo.findUserByEmail(email);
  if (!user) {
    verifyPassword(payload.password, DUMMY_PASSWORD_HASH);
    throw new UnauthorizedError('Email atau kata sandi salah.', 'INVALID_CREDENTIALS');
  }

  const passwordValid = verifyPassword(payload.password, user.password_hash);
  if (!passwordValid) {
    throw new UnauthorizedError('Email atau kata sandi salah.', 'INVALID_CREDENTIALS');
  }

  if (user.status !== 'active') {
    throw new ForbiddenError('Akun Anda sedang dinonaktifkan. Hubungi administrator.', 'ACCOUNT_SUSPENDED');
  }

  return createSessionForUser(user);
}

async function logout(rawToken) {
  if (typeof rawToken !== 'string' || !rawToken.trim()) {
    return { revoked: false };
  }
  const now = new Date().toISOString();
  const count = await authRepo.revokeSessionByTokenHash(hashSessionToken(rawToken.trim()), now);
  return { revoked: count > 0 };
}

async function authenticateSessionToken(rawToken) {
  if (typeof rawToken !== 'string' || !rawToken.trim()) {
    return null;
  }
  const now = new Date().toISOString();
  const row = await authRepo.findActiveSessionByTokenHash(hashSessionToken(rawToken.trim()), now);
  if (!row || row.status !== 'active') {
    return null;
  }
  return {
    sessionId: row.session_id,
    expiresAt: row.expires_at,
    user: sanitizeUser(row),
  };
}

async function listUsersForAdmin(query = {}) {
  await ensurePrimaryAdmin();
  return authRepo.listUsers({
    search: query.q || query.search || '',
    role: query.role || '',
    status: query.status || '',
    limit: query.limit || 100,
    offset: query.offset || 0,
  });
}

async function updateUserByAdmin(rawId, payload = {}, actor = {}) {
  const id = Number.parseInt(String(rawId), 10);
  if (!Number.isInteger(id) || id <= 0 || String(id) !== String(rawId).trim()) {
    throw new ValidationError('ID pengguna tidak valid.', 'INVALID_USER_ID');
  }

  const target = await authRepo.findUserById(id);
  if (!target) {
    throw new NotFoundError('Pengguna tidak ditemukan.', 'USER_NOT_FOUND');
  }

  const nextStatus = payload.status;
  const nextRole = payload.role;
  const patch = {};

  if (nextStatus !== undefined) {
    if (nextStatus !== 'active' && nextStatus !== 'suspended') {
      throw new ValidationError('Status pengguna tidak valid.', 'INVALID_STATUS');
    }
    patch.status = nextStatus;
  }

  if (nextRole !== undefined) {
    if (nextRole !== 'user' && nextRole !== 'admin') {
      throw new ValidationError('Peran pengguna tidak valid.', 'INVALID_ROLE');
    }
    patch.role = nextRole;
  }

  if (Object.keys(patch).length === 0) {
    throw new ValidationError('Tidak ada perubahan yang dikirim.', 'EMPTY_UPDATE');
  }

  if (target.email === PRIMARY_ADMIN_EMAIL) {
    if ((patch.role && patch.role !== 'admin') || (patch.status && patch.status !== 'active')) {
      throw new ValidationError(
        'Akun administrator utama (admin@selidiki.id) tidak dapat diturunkan atau dinonaktifkan.',
        'PRIMARY_ADMIN_PROTECTED'
      );
    }
  }

  if (actor?.userId && Number(actor.userId) === target.id) {
    if ((patch.role && patch.role !== 'admin') || (patch.status && patch.status !== 'active')) {
      throw new ValidationError(
        'Anda tidak dapat menonaktifkan atau menurunkan peran akun Anda sendiri.',
        'SELF_MODIFICATION_BLOCKED'
      );
    }
  }

  const now = new Date().toISOString();
  patch.updated_at = now;
  const updated = await authRepo.updateUser(target.id, patch);

  if (patch.status === 'suspended') {
    await authRepo.revokeSessionsByUserId(target.id, now);
  }

  try {
    await moderationAuditRepo.insert({
      action: 'ADMIN_USER_UPDATED',
      actorId: actor?.uid || actor?.email || 'admin',
      targetType: 'user',
      targetId: String(target.id),
      details: {
        email: target.email,
        previousStatus: target.status,
        newStatus: updated.status,
        previousRole: target.role,
        newRole: updated.role,
      },
    });
  } catch {
    // Audit logging is best-effort
  }

  return sanitizeUser(updated);
}

async function changePassword(userId, payload = {}, actor = {}) {
  const user = await authRepo.findUserById(userId);
  if (!user) {
    throw new NotFoundError('Pengguna tidak ditemukan.', 'USER_NOT_FOUND');
  }
  if (user.status !== 'active') {
    throw new ForbiddenError('Akun tidak aktif.', 'ACCOUNT_SUSPENDED');
  }

  const currentPassword = payload.currentPassword ?? payload.current_password;
  const newPassword = payload.newPassword ?? payload.new_password;

  if (typeof currentPassword !== 'string' || !currentPassword.length || currentPassword.length > 128) {
    throw new ValidationError('Kata sandi saat ini wajib diisi.', 'INVALID_CURRENT_PASSWORD');
  }
  if (!verifyPassword(currentPassword, user.password_hash)) {
    throw new UnauthorizedError('Kata sandi saat ini salah.', 'INVALID_CURRENT_PASSWORD');
  }

  const minLength = user.role === 'admin' ? 12 : 8;
  if (typeof newPassword !== 'string' || newPassword.length < minLength || newPassword.length > 128) {
    throw new ValidationError(
      `Kata sandi baru harus terdiri dari ${minLength} hingga 128 karakter.`,
      'INVALID_NEW_PASSWORD'
    );
  }
  if (newPassword === currentPassword) {
    throw new ValidationError('Kata sandi baru tidak boleh sama dengan kata sandi saat ini.', 'PASSWORD_UNCHANGED');
  }

  const now = new Date().toISOString();
  const updated = await authRepo.updateUser(user.id, {
    password_hash: hashPassword(newPassword),
    updated_at: now,
  });

  await authRepo.revokeSessionsByUserId(user.id, now);

  try {
    await moderationAuditRepo.insert({
      action: 'PASSWORD_CHANGED',
      actorId: actor?.email || user.email,
      targetType: 'user',
      targetId: String(user.id),
      details: { email: user.email },
    });
  } catch {
    // Audit logging is best-effort
  }

  return createSessionForUser(updated || user);
}

const emailReporterId = (id) => `email-account:${id}`;

async function deleteAccount({ token, email, password, confirmed }, { publicRequest = false } = {}) {
  const session = publicRequest ? null : await authenticateSessionToken(token);
  if (!publicRequest && !session) throw new UnauthorizedError('Sesi tidak valid atau telah berakhir.');
  const user = publicRequest ? await authRepo.findUserByEmail(normalizeEmail(email)) : await authRepo.findUserById(session.user.id);
  const forbidAdmin = () => { throw new ForbiddenError('Akun administrator tidak dapat dihapus melalui layanan ini.', 'ADMIN_DELETE_FORBIDDEN'); };
  const protectedAccount = user?.role === 'admin' || user?.email === PRIMARY_ADMIN_EMAIL;
  if (!publicRequest && protectedAccount) forbidAdmin();
  if (publicRequest && confirmed !== true) throw new ValidationError('Konfirmasi penghapusan akun diperlukan.', 'CONFIRMATION_REQUIRED');
  const invalid = () => { throw new UnauthorizedError('Email atau kata sandi salah, atau sesi telah berakhir.', 'INVALID_CREDENTIALS'); };
  if (typeof password !== 'string' || !password.length || password.length > 128 ||
      !verifyPassword(password, user?.password_hash || DUMMY_PASSWORD_HASH) || !user) invalid();
  if (protectedAccount) forbidAdmin();
  const deleted = await authRepo.deleteAccount({ user, sessionId: session?.sessionId,
    reporterHash: computeScopedHash('reporter', emailReporterId(user.id)) });
  if (!deleted) invalid();
}

module.exports = {
  deleteAccount,
  emailReporterId,
  PRIMARY_ADMIN_EMAIL,
  normalizeEmail,
  validateFullName,
  validatePassword,
  sanitizeUser,
  ensurePrimaryAdmin,
  signup,
  login,
  logout,
  authenticateSessionToken,
  listUsersForAdmin,
  updateUserByAdmin,
  changePassword,
};
