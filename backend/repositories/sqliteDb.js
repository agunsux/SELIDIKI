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

async function ensurePragmas(knex) {
  if (configuredInstances.has(knex)) return;
  await knex.raw('PRAGMA journal_mode = WAL;');
  await knex.raw('PRAGMA foreign_keys = ON;');
  await knex.raw('PRAGMA busy_timeout = 5000;');
  configuredInstances.add(knex);
}

async function ensureReady() {
  await ensurePragmas(activeKnex);
  await ensureHardeningSchema(activeKnex);
  return activeKnex;
}

module.exports = {
  getDb,
  setDb,
  ensureReady,
};
