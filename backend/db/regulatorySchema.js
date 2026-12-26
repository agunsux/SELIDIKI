'use strict';

const ensureSqliteObject = require('./ensureSqliteObject');

const VERIFIED_CATEGORIES_SQL = "'pindar_ojk','crypto_ojk','bank_id','ewallet_bi','sekuritas_ojk'";
const VERIFIED_COLUMNS_DEF = `
  id TEXT PRIMARY KEY NOT NULL, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  normalized_name TEXT NOT NULL, legal_entity_name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN (${VERIFIED_CATEGORIES_SQL})),
  regulator TEXT NOT NULL, license_number TEXT, entity_type TEXT NOT NULL,
  bank_code TEXT, bank_abbreviation TEXT, bank_bic TEXT, official_domains_json TEXT NOT NULL,
  aliases_json TEXT NOT NULL, official_cs_json TEXT NOT NULL DEFAULT '[]',
  verified_as_of TEXT NOT NULL, source_reference TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
`;

module.exports = async function ensureRegulatorySchema(db, options = {}) {
  const { readOnly = false } = options;
  const ensureObject = (sql) => ensureSqliteObject(db, sql, options);

  await ensureObject(`CREATE TABLE IF NOT EXISTS verified_entities (${VERIFIED_COLUMNS_DEF})`);

  // Upgrade pre-v1.11 verified_entities table (older CHECK constraint or missing official_cs_json)
  // only when write migrations are allowed (skipped when readOnly / SKIP_STARTUP_DB_BOOTSTRAP=true).
  if (!readOnly) {
    const meta = await db('sqlite_master')
      .where({ type: 'table', name: 'verified_entities' })
      .first('sql');
    const tableSql = String(meta?.sql || '');
    const needsCategoryCheckUpgrade = !tableSql.includes("'ewallet_bi'") || !tableSql.includes("'sekuritas_ojk'");
    const hasOfficialCs = tableSql.includes('official_cs_json');

    if (needsCategoryCheckUpgrade) {
      await db.transaction(async (trx) => {
        await trx.raw(`CREATE TABLE verified_entities_v111_new (${VERIFIED_COLUMNS_DEF})`);
        const csSelect = hasOfficialCs ? "COALESCE(official_cs_json, '[]')" : "'[]'";
        await trx.raw(`
          INSERT INTO verified_entities_v111_new (
            id, slug, name, normalized_name, legal_entity_name, category, regulator,
            license_number, entity_type, bank_code, bank_abbreviation, bank_bic,
            official_domains_json, aliases_json, official_cs_json, verified_as_of,
            source_reference, created_at, updated_at
          )
          SELECT
            id, slug, name, normalized_name, legal_entity_name, category, regulator,
            license_number, entity_type, bank_code, bank_abbreviation, bank_bic,
            official_domains_json, aliases_json, ${csSelect}, verified_as_of,
            source_reference, created_at, updated_at
          FROM verified_entities
        `);
        await trx.raw('DROP TABLE verified_entities');
        await trx.raw('ALTER TABLE verified_entities_v111_new RENAME TO verified_entities');
      });
    } else if (!hasOfficialCs) {
      await db.raw("ALTER TABLE verified_entities ADD COLUMN official_cs_json TEXT NOT NULL DEFAULT '[]'");
    }
  }

  await ensureObject('CREATE INDEX IF NOT EXISTS verified_entities_name_idx ON verified_entities (normalized_name)');
  await ensureObject('CREATE INDEX IF NOT EXISTS verified_entities_category_idx ON verified_entities (category)');
  await ensureObject(`CREATE TABLE IF NOT EXISTS live_url_verifier_cache (
    cache_key TEXT PRIMARY KEY NOT NULL, flagged INTEGER NOT NULL, expires_at INTEGER NOT NULL,
    payload_json TEXT
  )`);
  if (!readOnly) {
    const cacheMeta = await db('sqlite_master')
      .where({ type: 'table', name: 'live_url_verifier_cache' })
      .first('sql');
    if (cacheMeta?.sql && !String(cacheMeta.sql).includes('payload_json')) {
      await db.raw('ALTER TABLE live_url_verifier_cache ADD COLUMN payload_json TEXT');
    }
  }
};
