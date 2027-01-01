// db/sqliteMigrations.js
/**
 * Additive, idempotent SQLite schema migrations for SELIDIKI backend.
 * Never drops existing tables or data.
 */
const fs = require('fs');
const path = require('path');
const ensureSqliteObject = require('./ensureSqliteObject');

const migratedInstances = new WeakSet();

async function ensureHardeningSchema(knex, { readOnly = false } = {}) {
  if (migratedInstances.has(knex)) {
    return;
  }

  const filename = knex?.client?.config?.connection?.filename;
  if (!readOnly && filename && filename !== ':memory:') {
    const dir = path.dirname(filename);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const ensureObject = sql => ensureSqliteObject(knex, sql, { readOnly });
  const createTable = (name, define) => {
    if (readOnly) throw new Error(`Startup SQLite schema incomplete: missing table ${name}`);
    return knex.schema.createTable(name, define);
  };
  const alterTable = (name, define) => {
    if (readOnly) throw new Error(`Startup SQLite schema incomplete: missing column in ${name}`);
    return knex.schema.alterTable(name, define);
  };

  // 1. Preserve existing legacy tables (phone_nodes, risk_scores)
  if (!(await knex.schema.hasTable('phone_nodes'))) {
    await createTable('phone_nodes', (table) => {
      table.increments('id').primary();
      table.string('phone_hash').unique().notNullable();
      table.string('country_code');
      table.integer('risk_score').defaultTo(0);
      table.integer('report_count').defaultTo(0);
      table.timestamp('last_seen').defaultTo(knex.fn.now());
      table.string('status').defaultTo('active');
    });
  }

  if (!(await knex.schema.hasTable('risk_scores'))) {
    await createTable('risk_scores', (table) => {
      table.increments('id').primary();
      table.string('entity_id').notNullable();
      table.string('entity_type').notNullable();
      table.integer('score').notNullable();
      table.text('factors');
      table.float('confidence').notNullable();
      table.timestamp('created_at').defaultTo(knex.fn.now());
      table.timestamp('updated_at').defaultTo(knex.fn.now());
      table.index(['entity_id', 'entity_type']);
    });
  }

  // 2. Canonical Entities table (extended additively for v1.4 Threat-Intel Hub)
  if (!(await knex.schema.hasTable('entities'))) {
    await createTable('entities', (table) => {
      table.string('id', 64).primary();
      table.string('entity_type', 32).notNullable();
      table.string('lookup_hash', 128).unique().notNullable();
      table.string('bank_code', 32);
      table.string('masked_display', 255).notNullable();
      table.string('account_holder_name', 255);
      table.integer('name_validated').notNullable().defaultTo(0);
      table.integer('risk_score').notNullable().defaultTo(0);
      table.integer('approved_reports_count').notNullable().defaultTo(0);
      table.string('primary_category', 64);
      table.string('source_type', 32).notNullable().defaultTo('community');
      table.string('source_name', 64).notNullable().defaultTo('community');
      table.string('normalized_name', 255);
      table.string('normalized_domain', 255);
      table.string('external_ref', 255);
      table.string('last_seen_at', 64);
      table.integer('recency_decayed').notNullable().defaultTo(0);
      table.string('masked_value', 255);
      table.string('case_group_id', 64);
      table.string('moderation_status', 32).notNullable().defaultTo('pending');
      table.string('curated_label', 128);
      table.string('first_reported_at', 64);
      table.string('last_reported_at', 64);
      table.string('created_at', 64).notNullable();
      table.string('updated_at', 64).notNullable();
      table.index(['lookup_hash']);
      table.index(['entity_type', 'risk_score']);
    });
  } else {
    const entityAdditiveColumns = [
      ['source_type', (t) => t.string('source_type', 32).notNullable().defaultTo('community')],
      ['source_name', (t) => t.string('source_name', 64).notNullable().defaultTo('community')],
      ['normalized_name', (t) => t.string('normalized_name', 255)],
      ['normalized_domain', (t) => t.string('normalized_domain', 255)],
      ['external_ref', (t) => t.string('external_ref', 255)],
      ['last_seen_at', (t) => t.string('last_seen_at', 64)],
      ['recency_decayed', (t) => t.integer('recency_decayed').notNullable().defaultTo(0)],
      ['masked_value', (t) => t.string('masked_value', 255)],
      ['case_group_id', (t) => t.string('case_group_id', 64)],
      ['moderation_status', (t) => t.string('moderation_status', 32).notNullable().defaultTo('pending')],
      ['curated_label', (t) => t.string('curated_label', 128)],
    ];
    for (const [colName, addCol] of entityAdditiveColumns) {
      if (!(await knex.schema.hasColumn('entities', colName))) {
        await alterTable('entities', (table) => {
          addCol(table);
        });
      }
    }
  }

  await ensureObject('CREATE INDEX IF NOT EXISTS idx_entities_normalized_domain ON entities (normalized_domain)');
  await ensureObject('CREATE INDEX IF NOT EXISTS idx_entities_normalized_name ON entities (normalized_name)');
  await ensureObject('CREATE INDEX IF NOT EXISTS idx_entities_source_name ON entities (source_name)');
  await ensureObject('CREATE INDEX IF NOT EXISTS idx_entities_primary_category ON entities (primary_category)');
  await ensureObject('CREATE INDEX IF NOT EXISTS idx_entities_type_source ON entities (entity_type, source_name)');
  await ensureObject('CREATE INDEX IF NOT EXISTS idx_entities_case_group ON entities (case_group_id)');

  // 3. Fraud Reports table (additive columns if table already exists)
  if (!(await knex.schema.hasTable('fraud_reports'))) {
    await createTable('fraud_reports', (table) => {
      table.increments('id').primary();
      table.string('tracking_id', 64).unique();
      table.string('entity_id', 64);
      table.string('reporter_id', 128).notNullable();
      table.string('target_hash', 128).notNullable();
      table.string('target_type', 32).notNullable();
      table.string('bank_code', 32);
      table.string('category', 64).notNullable();
      table.text('description');
      table.text('evidence');
      table.text('evidence_url');
      table.string('province', 64);
      table.string('status', 32).notNullable().defaultTo('PENDING');
      table.string('moderator_id', 128);
      table.text('moderation_note');
      table.string('moderated_at', 64);
      table.integer('confidence').defaultTo(50);
      table.string('case_group_id', 64);
      table.string('linked_role', 16).notNullable().defaultTo('primary');
      table.string('masked_value', 255);
      table.text('evidence_summary');
      table.string('source_label', 64);
      table.string('created_at', 64).notNullable();
      table.string('updated_at', 64);
      table.index(['target_hash', 'created_at']);
      table.index(['entity_id', 'status', 'created_at']);
      table.index(['entity_id', 'reporter_id', 'status']);
    });
  } else {
    const additiveColumns = [
      ['tracking_id', (t) => t.string('tracking_id', 64)],
      ['entity_id', (t) => t.string('entity_id', 64)],
      ['bank_code', (t) => t.string('bank_code', 32)],
      ['description', (t) => t.text('description')],
      ['evidence_url', (t) => t.text('evidence_url')],
      ['province', (t) => t.string('province', 64)],
      ['status', (t) => t.string('status', 32).notNullable().defaultTo('PENDING')],
      ['moderator_id', (t) => t.string('moderator_id', 128)],
      ['moderation_note', (t) => t.text('moderation_note')],
      ['moderated_at', (t) => t.string('moderated_at', 64)],
      ['confidence', (t) => t.integer('confidence').defaultTo(50)],
      ['case_group_id', (t) => t.string('case_group_id', 64)],
      ['linked_role', (t) => t.string('linked_role', 16).notNullable().defaultTo('primary')],
      ['masked_value', (t) => t.string('masked_value', 255)],
      ['evidence_summary', (t) => t.text('evidence_summary')],
      ['source_label', (t) => t.string('source_label', 64)],
      ['updated_at', (t) => t.string('updated_at', 64)],
    ];

    for (const [colName, addCol] of additiveColumns) {
      const exists = await knex.schema.hasColumn('fraud_reports', colName);
      if (!exists) {
        await alterTable('fraud_reports', (table) => {
          addCol(table);
        });
      }
    }

  }
  await ensureObject('CREATE INDEX IF NOT EXISTS idx_fraud_reports_entity_status_created ON fraud_reports (entity_id, status, created_at)');
  await ensureObject('CREATE INDEX IF NOT EXISTS idx_fraud_reports_dedup ON fraud_reports (entity_id, reporter_id, status)');
  await ensureObject('CREATE INDEX IF NOT EXISTS idx_fraud_reports_case_group ON fraud_reports (case_group_id)');
  await ensureObject('CREATE UNIQUE INDEX IF NOT EXISTS idx_fraud_reports_tracking_id ON fraud_reports (tracking_id)');
  await ensureObject("CREATE UNIQUE INDEX IF NOT EXISTS idx_fraud_reports_active_dedup ON fraud_reports (entity_id, reporter_id) WHERE status IN ('PENDING', 'APPROVED')");

  // 4. Risk Score History (auditable cumulative ledger)
  if (!(await knex.schema.hasTable('risk_score_history'))) {
    await createTable('risk_score_history', (table) => {
      table.string('id', 64).primary();
      table.string('entity_id', 64).notNullable();
      table.integer('previous_score').notNullable();
      table.integer('delta').notNullable();
      table.integer('new_score').notNullable();
      table.text('reason').notNullable();
      table.string('source_type', 64).notNullable();
      table.string('source_ref_id', 128);
      table.string('created_at', 64).notNullable();
      table.index(['entity_id', 'created_at']);
    });
  }

  // 5. Disputes table
  if (!(await knex.schema.hasTable('disputes'))) {
    await createTable('disputes', (table) => {
      table.string('id', 64).primary();
      table.string('entity_id', 64).notNullable();
      table.string('claimant_contact_hash', 128).notNullable();
      table.text('reason').notNullable();
      table.text('evidence_ref');
      table.string('status', 32).notNullable().defaultTo('OPEN');
      table.text('admin_note');
      table.string('created_at', 64).notNullable();
      table.string('updated_at', 64).notNullable();
      table.index(['entity_id', 'status']);
    });
  }

  // 6. Verified Merchants (Trust-Badge profiles)
  if (!(await knex.schema.hasTable('merchants'))) {
    await createTable('merchants', (table) => {
      table.string('id', 64).primary();
      table.string('slug', 128).unique().notNullable();
      table.string('name', 255).notNullable();
      table.string('category', 64);
      table.string('city', 128);
      table.string('verification_level', 64);
      table.string('official_phone_masked', 64);
      table.string('official_phone_hash', 128);
      table.string('official_bank_code', 32);
      table.string('official_account_masked', 64);
      table.string('official_account_hash', 128);
      table.string('trust_badge', 64).notNullable().defaultTo('VERIFIED_MERCHANT');
      table.string('status', 32).notNullable().defaultTo('CLEAN');
      table.string('verified_at', 64);
      table.string('created_at', 64).notNullable();
      table.string('updated_at', 64).notNullable();
      table.index(['slug']);
    });
  } else {
    for (const [column, length] of [['city', 128], ['verification_level', 64]]) {
      if (!(await knex.schema.hasColumn('merchants', column))) {
        await alterTable('merchants', table => table.string(column, length));
      }
    }
  }

  await ensureObject('CREATE INDEX IF NOT EXISTS idx_fraud_reports_queue ON fraud_reports (status, created_at, id)');
  for (const column of ['plan_tier', 'store_links_json', 'bank_name', 'account_holder_name', 'verification_code', 'expires_at', 'review_note']) {
    if (!(await knex.schema.hasColumn('merchants', column))) {
      await alterTable('merchants', table => table.text(column));
    }
  }
  await ensureObject('CREATE UNIQUE INDEX IF NOT EXISTS idx_merchants_verification_code ON merchants (verification_code)');
  await ensureObject('CREATE INDEX IF NOT EXISTS idx_merchants_phone ON merchants (official_phone_hash)');
  await ensureObject('CREATE INDEX IF NOT EXISTS idx_merchants_account ON merchants (official_account_hash)');
  await ensureObject('CREATE INDEX IF NOT EXISTS idx_merchants_queue ON merchants (status, created_at, id)');
  await ensureObject('CREATE INDEX IF NOT EXISTS idx_disputes_queue ON disputes (status, created_at, id)');

  // 7. Append-Only Lookup Logs (FraudDataCollector)
  if (!(await knex.schema.hasTable('lookup_logs'))) {
    await createTable('lookup_logs', (table) => {
      table.string('id', 64).primary();
      table.string('query_id', 64).notNullable();
      table.string('entity_id', 64);
      table.string('entity_type', 32).notNullable();
      table.string('lookup_hash', 128).notNullable();
      table.integer('risk_score').notNullable().defaultTo(0);
      table.string('risk_label', 64);
      table.integer('cache_hit').notNullable().defaultTo(0);
      table.string('actor_hash', 128);
      table.text('metadata');
      table.string('created_at', 64).notNullable();
      table.index(['lookup_hash', 'created_at']);
    });
  }

  // 8. Append-Only Fraud Signals (Scam text intelligence)
  if (!(await knex.schema.hasTable('fraud_signals'))) {
    await createTable('fraud_signals', (table) => {
      table.string('id', 64).primary();
      table.string('query_id', 64);
      table.string('signal_type', 64).notNullable();
      table.string('source', 32).notNullable();
      table.integer('risk_score').notNullable().defaultTo(0);
      table.text('extracted_entities');
      table.text('signals_json');
      table.string('text_hash', 128);
      table.string('created_at', 64).notNullable();
      table.index(['signal_type', 'created_at']);
    });
  }

  // 9. Moderation & Dispute Audit Logs
  if (!(await knex.schema.hasTable('moderation_audit_logs'))) {
    await createTable('moderation_audit_logs', (table) => {
      table.string('id', 64).primary();
      table.string('action', 64).notNullable();
      table.string('actor_id', 128);
      table.string('target_type', 64).notNullable();
      table.string('target_id', 128).notNullable();
      table.text('details');
      table.string('created_at', 64).notNullable();
      table.index(['target_type', 'target_id']);
    });
  }

  // 10. Bank Validation Cache (prevents duplicate paid provider hits)
  if (!(await knex.schema.hasTable('bank_validation_cache'))) {
    await createTable('bank_validation_cache', (table) => {
      table.string('lookup_key', 128).primary();
      table.string('bank_code', 32).notNullable();
      table.string('account_holder_name', 255);
      table.integer('name_validated').notNullable().defaultTo(0);
      table.string('provider_id', 64);
      table.string('expires_at', 64).notNullable();
      table.string('created_at', 64).notNullable();
    });
  }

  // 11. B2B API Keys (commercial pilot & partner metering; stores hash only, never raw key)
  if (!(await knex.schema.hasTable('api_keys'))) {
    await createTable('api_keys', (table) => {
      table.string('id', 64).primary();
      table.string('client_name', 255).notNullable();
      table.string('contact_email', 255).notNullable();
      table.string('plan', 32).notNullable().defaultTo('PILOT');
      table.string('key_prefix', 32).notNullable();
      table.string('key_hash', 128).unique().notNullable();
      table.integer('monthly_quota').notNullable().defaultTo(100);
      table.string('status', 32).notNullable().defaultTo('ACTIVE');
      table.string('created_by', 128);
      table.string('created_at', 64).notNullable();
      table.string('revoked_at', 64);
      table.string('last_used_at', 64);
      table.index(['status', 'created_at']);
      table.index(['key_prefix']);
    });
  }

  // 12. API Usage Logs (monthly quota tracking & B2B metering)
  if (!(await knex.schema.hasTable('api_usage_logs'))) {
    await createTable('api_usage_logs', (table) => {
      table.increments('id').primary();
      table.string('api_key_id', 64).references('id').inTable('api_keys').onDelete('SET NULL');
      table.string('key_source', 32).notNullable();
      table.string('endpoint', 255).notNullable();
      table.string('method', 16).notNullable();
      table.integer('status_code');
      table.string('billing_period', 16).notNullable();
      table.string('created_at', 64).notNullable();
      table.index(['api_key_id', 'billing_period']);
      table.index(['billing_period', 'key_source']);
    });
  }

  // 13. Bot Processed Events (strict webhook idempotency for Telegram & WhatsApp)
  if (!(await knex.schema.hasTable('bot_processed_events'))) {
    await createTable('bot_processed_events', (table) => {
      table.string('event_key', 128).primary();
      table.string('channel', 32).notNullable();
      table.string('created_at', 64).notNullable();
      table.index(['channel', 'created_at']);
    });
  }

  // 14. Bot Usage Logs (UU PDP sender_hash only — never raw chat_id or phone number)
  if (!(await knex.schema.hasTable('bot_usage_logs'))) {
    await createTable('bot_usage_logs', (table) => {
      table.increments('id').primary();
      table.string('channel', 32).notNullable();
      table.string('sender_hash', 128).notNullable();
      table.string('action_type', 32).notNullable();
      table.string('billing_period', 16).notNullable();
      table.string('created_at', 64).notNullable();
      table.index(['channel', 'sender_hash', 'billing_period']);
      table.index(['billing_period', 'channel', 'action_type']);
    });
  }

  // 15. Public Beta Waitlist Entries (UU PDP: stores HMAC email_hash only, never plaintext email)
  if (!(await knex.schema.hasTable('waitlist_entries'))) {
    await createTable('waitlist_entries', (table) => {
      table.string('id', 64).primary();
      table.string('email_hash', 128).unique().notNullable();
      table.string('plan_interest', 64).notNullable().defaultTo('pro_umkm');
      table.integer('device_count');
      table.text('note');
      table.string('created_at', 64).notNullable();
      table.string('updated_at', 64).notNullable();
      table.index(['plan_interest', 'created_at']);
    });
  } else if (!(await knex.schema.hasColumn('waitlist_entries', 'device_count'))) {
    await alterTable('waitlist_entries', (table) => {
      table.integer('device_count');
    });
  }

  // 16. Lightweight Daily Quota Guard Counters (HMAC actor key only — never raw IP/phone)
  if (!(await knex.schema.hasTable('daily_quota_usage'))) {
    await createTable('daily_quota_usage', (table) => {
      table.string('quota_key', 192).primary();
      table.string('scope', 64).notNullable();
      table.string('day_utc', 16).notNullable();
      table.integer('hit_count').notNullable().defaultTo(0);
      table.string('updated_at', 64).notNullable();
      table.index(['scope', 'day_utc']);
    });
  }

  // 17. Threat-Intel Sync Runs Audit Log (URLhaus, OpenPhish, PhishTank, OJK Satgas PASTI)
  if (!(await knex.schema.hasTable('sync_runs'))) {
    await createTable('sync_runs', (table) => {
      table.string('id', 64).primary();
      table.string('source_name', 64).notNullable();
      table.string('source_label', 128).notNullable();
      table.text('feed_url');
      table.string('status', 32).notNullable();
      table.integer('records_fetched').notNullable().defaultTo(0);
      table.integer('records_ingested').notNullable().defaultTo(0);
      table.integer('records_updated').notNullable().defaultTo(0);
      table.integer('records_skipped').notNullable().defaultTo(0);
      table.integer('duration_ms').notNullable().defaultTo(0);
      table.text('error_message');
      table.string('started_at', 64).notNullable();
      table.string('finished_at', 64).notNullable();
      table.index(['source_name', 'finished_at']);
    });
  }

  // 18. Social Public Signal Staging (Anti-Defamation >=3 Distinct Authors Gate — ZERO raw PII/tweets)
  await ensureObject(`CREATE TABLE IF NOT EXISTS social_signal_staging (
    id TEXT PRIMARY KEY NOT NULL,
    entity_type TEXT NOT NULL CHECK (entity_type IN ('phone','bank_account')),
    entity_hash TEXT NOT NULL,
    bank_code TEXT,
    masked_display TEXT NOT NULL,
    author_hash TEXT NOT NULL,
    scam_hint TEXT NOT NULL DEFAULT 'lainnya',
    seen_at TEXT NOT NULL,
    source_provider TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`);
  await ensureObject('CREATE UNIQUE INDEX IF NOT EXISTS idx_social_staging_unique ON social_signal_staging (entity_type, entity_hash, author_hash)');
  await ensureObject('CREATE INDEX IF NOT EXISTS idx_social_staging_hash_seen ON social_signal_staging (entity_type, entity_hash, seen_at)');

  // 19. Monthly Maintenance & Recency Decay Audit Log (runs on the 5th of each month via GitHub Actions)
  await ensureObject(`CREATE TABLE IF NOT EXISTS monthly_maintenance_runs (
    id TEXT PRIMARY KEY NOT NULL,
    run_at TEXT NOT NULL,
    provider TEXT NOT NULL,
    tweets_scanned INTEGER NOT NULL DEFAULT 0,
    signals_staged INTEGER NOT NULL DEFAULT 0,
    entities_promoted INTEGER NOT NULL DEFAULT 0,
    phones_decayed INTEGER NOT NULL DEFAULT 0,
    feeds_synced INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    notes TEXT
  )`);
  await ensureObject('CREATE INDEX IF NOT EXISTS idx_monthly_maintenance_run_at ON monthly_maintenance_runs (run_at)');

  // 20. Verified Sellers (v1.14 /v/[slug] Pilot Badge — zero raw PII / KTP / NIK)
  await ensureObject(`CREATE TABLE IF NOT EXISTS verified_sellers (
    id TEXT PRIMARY KEY NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    business_name TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('umkm','jastip','gadget','otomotif','jasa','lainnya')),
    city TEXT,
    platform_links_json TEXT,
    masked_phone TEXT NOT NULL,
    phone_hmac TEXT NOT NULL,
    bank_code TEXT NOT NULL,
    masked_account TEXT NOT NULL,
    account_hmac TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','suspended','revoked')),
    verification_tier TEXT NOT NULL DEFAULT 'pilot_basic' CHECK (verification_tier IN ('pilot_basic','verified_business')),
    verified_at TEXT,
    notes_public TEXT,
    moderation_note TEXT,
    applicant_contact_hash TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);
  await ensureObject('CREATE INDEX IF NOT EXISTS idx_verified_sellers_status ON verified_sellers (status, created_at)');
  await ensureObject('CREATE INDEX IF NOT EXISTS idx_verified_sellers_account_hmac ON verified_sellers (account_hmac)');
  await ensureObject('CREATE INDEX IF NOT EXISTS idx_verified_sellers_phone_hmac ON verified_sellers (phone_hmac)');

  await require('./blogSchema').ensureBlogSchema(knex, { readOnly });
  await require('./authSchema').ensureAuthSchema(knex, { readOnly });
  await require('./regulatorySchema')(knex, { readOnly });
  migratedInstances.add(knex);
}

function resetMigrationCache(knex) {
  if (knex) {
    migratedInstances.delete(knex);
  }
}

module.exports = {
  ensureHardeningSchema,
  resetMigrationCache,
};
