'use strict';

const sqliteDb = require('./sqliteDb');
const { randomUUID } = require('node:crypto');

const SAFE_USER_COLUMNS = [
  'id',
  'email',
  'full_name',
  'role',
  'status',
  'created_at',
  'updated_at',
  'last_login_at',
];

async function findUserByEmail(email) {
  const db = await sqliteDb.ensureReady();
  const row = await db('users').where({ email }).first();
  return row || null;
}

async function findUserById(id) {
  const db = await sqliteDb.ensureReady();
  const row = await db('users').where({ id }).first();
  return row || null;
}

async function createUser({ email, full_name, password_hash, role = 'user', status = 'active', now }) {
  const db = await sqliteDb.ensureReady();
  const [row] = await db('users').insert(
    {
      email,
      full_name,
      password_hash,
      role,
      status,
      created_at: now,
      updated_at: now,
      last_login_at: null,
    },
    '*'
  );
  return row;
}

async function updateUser(id, patch) {
  const db = await sqliteDb.ensureReady();
  const [row] = await db('users').where({ id }).update(patch, '*');
  return row || null;
}

async function touchLastLogin(id, now) {
  const db = await sqliteDb.ensureReady();
  const [row] = await db('users')
    .where({ id })
    .update({ last_login_at: now, updated_at: now }, '*');
  return row || null;
}

async function listUsers({ search, role, status, limit = 100, offset = 0 } = {}) {
  const db = await sqliteDb.ensureReady();
  const safeLimit = Math.min(Math.max(Number.parseInt(String(limit), 10) || 100, 1), 200);
  const safeOffset = Math.max(Number.parseInt(String(offset), 10) || 0, 0);

  const query = db('users').select(
    ...SAFE_USER_COLUMNS.map((col) => col)
  );

  if (search && typeof search === 'string' && search.trim()) {
    const term = search.trim();
    query.where((builder) =>
      builder
        .whereRaw('instr(lower(email), lower(?)) > 0', [term])
        .orWhereRaw('instr(lower(full_name), lower(?)) > 0', [term])
    );
  }
  if (role && (role === 'user' || role === 'admin')) {
    query.where({ role });
  }
  if (status && (status === 'active' || status === 'suspended')) {
    query.where({ status });
  }

  const users = await query
    .orderByRaw("CASE WHEN role = 'admin' THEN 0 ELSE 1 END ASC")
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(safeLimit)
    .offset(safeOffset);

  const allCounts = await db('users').select('role', 'status').count({ count: '*' }).groupBy('role', 'status');
  const summary = {
    total: 0,
    admins: 0,
    users: 0,
    active: 0,
    suspended: 0,
  };
  for (const row of allCounts) {
    const count = Number(row.count || 0);
    summary.total += count;
    if (row.role === 'admin') summary.admins += count;
    else summary.users += count;
    if (row.status === 'active') summary.active += count;
    else if (row.status === 'suspended') summary.suspended += count;
  }

  return { users, summary };
}

async function createSession({ user_id, token_hash, expires_at, now }) {
  const db = await sqliteDb.ensureReady();
  const [row] = await db('user_sessions').insert(
    {
      user_id,
      token_hash,
      expires_at,
      revoked_at: null,
      created_at: now,
    },
    '*'
  );
  return row;
}

async function findActiveSessionByTokenHash(tokenHash, now) {
  const db = await sqliteDb.ensureReady();
  const row = await db('user_sessions as s')
    .join('users as u', 'u.id', 's.user_id')
    .select(
      's.id as session_id',
      's.expires_at as expires_at',
      'u.id as id',
      'u.email as email',
      'u.full_name as full_name',
      'u.role as role',
      'u.status as status',
      'u.created_at as created_at',
      'u.updated_at as updated_at',
      'u.last_login_at as last_login_at'
    )
    .where('s.token_hash', tokenHash)
    .whereNull('s.revoked_at')
    .where('s.expires_at', '>', now)
    .first();
  return row || null;
}

async function revokeSessionByTokenHash(tokenHash, now) {
  const db = await sqliteDb.ensureReady();
  return db('user_sessions')
    .where({ token_hash: tokenHash })
    .whereNull('revoked_at')
    .update({ revoked_at: now });
}

async function revokeSessionsByUserId(userId, now) {
  const db = await sqliteDb.ensureReady();
  return db('user_sessions')
    .where({ user_id: userId })
    .whereNull('revoked_at')
    .update({ revoked_at: now });
}

async function deleteAccount({ user, sessionId, reporterHash }) {
  const db = await sqliteDb.ensureReady();
  await db.raw('PRAGMA secure_delete = ON');
  return db.transaction(async (trx) => {
    const now = new Date().toISOString();
    if (sessionId && !await trx('user_sessions').where({ id: sessionId, user_id: user.id })
      .whereNull('revoked_at').where('expires_at', '>', now).first()) return false;
    const deleted = await trx('users').where({ id: user.id, role: 'user', password_hash: user.password_hash }).del();
    if (deleted !== 1) return false;
    await trx('user_sessions').where({ user_id: user.id }).del();
    const reports = trx('fraud_reports').where({ reporter_id: reporterHash });
    const anonymized = await reports.update({
      reporter_id: trx.raw('lower(hex(randomblob(32)))'),
      description: null, evidence: null, evidence_url: null, province: null, moderation_note: null,
    });
    await trx('moderation_audit_logs').where({ target_type: 'user', target_id: String(user.id) })
      .orWhere({ actor_id: user.email }).del();
    await trx('moderation_audit_logs').insert({
      id: randomUUID(), action: 'ACCOUNT_DELETED', target_type: 'account_deletion',
      target_id: 'anonymous', details: JSON.stringify({ reports_anonymized: anonymized }), created_at: now,
    });
    return true;
  });
}

module.exports = {
  deleteAccount,
  findUserByEmail,
  findUserById,
  createUser,
  updateUser,
  touchLastLogin,
  listUsers,
  createSession,
  findActiveSessionByTokenHash,
  revokeSessionByTokenHash,
  revokeSessionsByUserId,
};
