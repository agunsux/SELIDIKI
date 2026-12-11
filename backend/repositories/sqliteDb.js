// repositories/sqliteDb.js
/**
 * Internal SQLite/Knex database handle isolated strictly within repositories/.
 * Enforces SQLite WAL mode, foreign keys, and busy_timeout on initialization.
 * Swapping to Supabase PostgreSQL later requires touching ONLY backend/repositories/.
 */
const defaultKnex = require('../db/knex');
const { ensureHardeningSchema } = require('../db/sqliteMigrations');

let activeKnex = defaultKnex;
const configuredInstances = new WeakSet();

function getDb() {
  return activeKnex;
}

function setDb(customKnex) {
  activeKnex = customKnex || defaultKnex;
}

async function ensurePragmas(knex, readOnly) {
  if (configuredInstances.has(knex)) return;
  const [row] = await knex.raw('PRAGMA journal_mode');
  if (row?.journal_mode !== 'wal' && knex.client.config.connection.filename !== ':memory:') {
    if (readOnly) throw new Error('Startup SQLite requires an existing WAL database');
    await knex.raw('PRAGMA journal_mode = WAL;');
  }
  await knex.raw('PRAGMA foreign_keys = ON;');
  await knex.raw('PRAGMA busy_timeout = 5000;');
  configuredInstances.add(knex);
}

async function ensureReady({ readOnly = false } = {}) {
  const db = activeKnex;
  await ensurePragmas(db, readOnly);
  await ensureHardeningSchema(db, { readOnly });
  return db;
}

module.exports = {
  getDb,
  setDb,
  ensureReady,
};
