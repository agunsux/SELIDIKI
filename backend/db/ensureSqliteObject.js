'use strict';

// Check the catalog before issuing DDL. IF NOT EXISTS still issues a write-class statement.
async function ensureSqliteObject(db, sql, { readOnly = false } = {}) {
  const match = /^CREATE (?:UNIQUE )?(TABLE|INDEX) IF NOT EXISTS ([a-z0-9_]+)/i.exec(sql);
  if (!match) throw new Error('Unsupported SQLite schema declaration');
  const [, type, name] = match;
  const existing = await db('sqlite_master').where({ type: type.toLowerCase(), name }).first('name');
  if (existing) return;
  if (readOnly) throw new Error(`Startup SQLite schema incomplete: missing ${type.toLowerCase()} ${name}`);
  await db.raw(sql);
}

module.exports = ensureSqliteObject;