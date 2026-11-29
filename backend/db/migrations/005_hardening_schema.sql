-- db/migrations/005_hardening_schema.sql
-- Additive PostgreSQL schema parity for SELIDIKI Production Hardening
-- Never drops existing data; aligns Supabase/PostgreSQL schema with SQLite repositories.

CREATE TABLE IF NOT EXISTS entities (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_type             VARCHAR(32)  NOT NULL,
    lookup_hash             VARCHAR(128) UNIQUE NOT NULL,
    bank_code               VARCHAR(32),
    masked_display          VARCHAR(128) NOT NULL,
    account_holder_name     VARCHAR(255),
    name_validated          BOOLEAN      NOT NULL DEFAULT FALSE,
    risk_score              SMALLINT     NOT NULL DEFAULT 0 CHECK (risk_score BETWEEN 0 AND 100),
    approved_reports_count  INT          NOT NULL DEFAULT 0,
    primary_category        VARCHAR(64),
    first_reported_at       TIMESTAMPTZ,
    last_reported_at        TIMESTAMPTZ,
    created_at              TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_entities_lookup_hash ON entities(lookup_hash);
CREATE INDEX IF NOT EXISTS idx_entities_type_risk ON entities(entity_type, risk_score DESC);

CREATE TABLE IF NOT EXISTS risk_score_history (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_id       UUID         NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    previous_score  SMALLINT     NOT NULL CHECK (previous_score BETWEEN 0 AND 100),
    delta           SMALLINT     NOT NULL,
    new_score       SMALLINT     NOT NULL CHECK (new_score BETWEEN 0 AND 100),
    reason          TEXT         NOT NULL,
    source_type     VARCHAR(64)  NOT NULL,
    source_ref_id   VARCHAR(128),
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_risk_history_entity ON risk_score_history(entity_id, created_at DESC);

CREATE TABLE IF NOT EXISTS disputes (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_id               UUID         NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    claimant_contact_hash   VARCHAR(128) NOT NULL,
    reason                  TEXT         NOT NULL,
    evidence_ref            TEXT,
    status                  VARCHAR(32)  NOT NULL DEFAULT 'OPEN'
                            CHECK (status IN ('OPEN', 'UNDER_REVIEW', 'RESOLVED_CLEARED', 'REJECTED')),
    admin_note              TEXT,
    created_at              TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_disputes_entity_status ON disputes(entity_id, status);

CREATE TABLE IF NOT EXISTS merchants (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug                    VARCHAR(128) UNIQUE NOT NULL,
    name                    VARCHAR(255) NOT NULL,
    category                VARCHAR(64),
    official_phone_masked   VARCHAR(64),
    official_phone_hash     VARCHAR(128),
    official_bank_code      VARCHAR(32),
    official_account_masked VARCHAR(64),
    official_account_hash   VARCHAR(128),
    trust_badge             VARCHAR(64)  NOT NULL DEFAULT 'VERIFIED_MERCHANT',
    status                  VARCHAR(32)  NOT NULL DEFAULT 'CLEAN',
    verified_at             TIMESTAMPTZ,
    created_at              TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lookup_logs (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    query_id    VARCHAR(64)  NOT NULL,
    entity_id   VARCHAR(64),
    entity_type VARCHAR(32)  NOT NULL,
    lookup_hash VARCHAR(128) NOT NULL,
    risk_score  SMALLINT     NOT NULL DEFAULT 0,
    risk_label  VARCHAR(64),
    cache_hit   BOOLEAN      NOT NULL DEFAULT FALSE,
    actor_hash  VARCHAR(128),
    metadata    JSONB        DEFAULT '{}',
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lookup_logs_hash ON lookup_logs(lookup_hash, created_at DESC);

CREATE TABLE IF NOT EXISTS fraud_signals (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    query_id           VARCHAR(64),
    signal_type        VARCHAR(64) NOT NULL,
    source             VARCHAR(32) NOT NULL,
    risk_score         SMALLINT    NOT NULL DEFAULT 0,
    extracted_entities JSONB       DEFAULT '[]',
    signals_json       JSONB       DEFAULT '[]',
    text_hash          VARCHAR(128),
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fraud_signals_type ON fraud_signals(signal_type, created_at DESC);

CREATE TABLE IF NOT EXISTS moderation_audit_logs (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    action      VARCHAR(64)  NOT NULL,
    actor_id    VARCHAR(128),
    target_type VARCHAR(64)  NOT NULL,
    target_id   VARCHAR(128) NOT NULL,
    details     JSONB        DEFAULT '{}',
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bank_validation_cache (
    lookup_key          VARCHAR(128) PRIMARY KEY,
    bank_code           VARCHAR(32)  NOT NULL,
    account_holder_name VARCHAR(255),
    name_validated      BOOLEAN      NOT NULL DEFAULT FALSE,
    provider_id         VARCHAR(64),
    expires_at          TIMESTAMPTZ  NOT NULL,
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Active-report reporter deduplication index (prevents duplicate PENDING/APPROVED brigading)
CREATE UNIQUE INDEX IF NOT EXISTS idx_fraud_reports_active_dedup
    ON fraud_reports (target_hash, reporter_hash)
    WHERE reporter_hash IS NOT NULL AND status IN ('pending', 'verified');

-- Disable legacy auto-overwrite triggers AND functions from migrations 002/003 so PENDING reports never overwrite/inflate scores
DROP TRIGGER IF EXISTS trigger_update_phone_risk ON fraud_reports;
DROP TRIGGER IF EXISTS trigger_update_profile_risk ON fraud_reports;
DROP FUNCTION IF EXISTS update_phone_risk_score();
DROP FUNCTION IF EXISTS update_profile_risk_score();
