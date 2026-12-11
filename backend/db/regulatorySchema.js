'use strict';

const ensureSqliteObject = require('./ensureSqliteObject');

module.exports = async function ensureRegulatorySchema(db, options) {
  const ensureObject = sql => ensureSqliteObject(db, sql, options);
  await ensureObject(`CREATE TABLE IF NOT EXISTS verified_entities (
    id TEXT PRIMARY KEY NOT NULL, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
    normalized_name TEXT NOT NULL, legal_entity_name TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('pindar_ojk','crypto_ojk','bank_id')),
    regulator TEXT NOT NULL, license_number TEXT, entity_type TEXT NOT NULL,
    bank_code TEXT, bank_abbreviation TEXT, bank_bic TEXT, official_domains_json TEXT NOT NULL,
    aliases_json TEXT NOT NULL, verified_as_of TEXT NOT NULL, source_reference TEXT NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  )`);
  await ensureObject('CREATE INDEX IF NOT EXISTS verified_entities_name_idx ON verified_entities (normalized_name)');
  await ensureObject('CREATE INDEX IF NOT EXISTS verified_entities_category_idx ON verified_entities (category)');
  await ensureObject(`CREATE TABLE IF NOT EXISTS live_url_verifier_cache (
    cache_key TEXT PRIMARY KEY NOT NULL, flagged INTEGER NOT NULL, expires_at INTEGER NOT NULL
  )`);
};