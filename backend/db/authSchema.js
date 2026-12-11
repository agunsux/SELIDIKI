'use strict';

const ensureSqliteObject = require('./ensureSqliteObject');

/**
 * Additive, idempotent SQLite schema for SELIDIKI v1.6 User Authentication & Admin Panel.
 */
async function ensureAuthSchema(db, options) {
  const ensureObject = sql => ensureSqliteObject(db, sql, options);
  await ensureObject(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_login_at TEXT
  )`);

  await ensureObject(`CREATE TABLE IF NOT EXISTS user_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT UNIQUE NOT NULL,
    expires_at TEXT NOT NULL,
    revoked_at TEXT,
    created_at TEXT NOT NULL
  )`);

  await ensureObject('CREATE INDEX IF NOT EXISTS idx_users_role_status ON users(role, status)');
  await ensureObject('CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id ON user_sessions(user_id)');
  await ensureObject('CREATE INDEX IF NOT EXISTS idx_user_sessions_expires_at ON user_sessions(expires_at)');
}

module.exports = { ensureAuthSchema };
