-- db/migrations/006_b2b_api_metering.sql
-- Additive PostgreSQL schema parity for SELIDIKI v1.1 B2B API Key Management & Usage Metering.
-- Stores only key_prefix + cryptographic key_hash (never plaintext API keys).

CREATE TABLE IF NOT EXISTS api_keys (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_name     VARCHAR(255) NOT NULL,
    contact_email   VARCHAR(255) NOT NULL,
    plan            VARCHAR(32)  NOT NULL DEFAULT 'PILOT'
                    CHECK (plan IN ('PILOT', 'UMKM_100', 'BUSINESS_500', 'CUSTOM')),
    key_prefix      VARCHAR(32)  NOT NULL,
    key_hash        VARCHAR(128) UNIQUE NOT NULL,
    monthly_quota   INT          NOT NULL DEFAULT 100 CHECK (monthly_quota >= 0),
    status          VARCHAR(32)  NOT NULL DEFAULT 'ACTIVE'
                    CHECK (status IN ('ACTIVE', 'REVOKED')),
    created_by      VARCHAR(128),
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    revoked_at      TIMESTAMPTZ,
    last_used_at    TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_api_keys_status_created ON api_keys(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_api_keys_prefix ON api_keys(key_prefix);

CREATE TABLE IF NOT EXISTS api_usage_logs (
    id              BIGSERIAL PRIMARY KEY,
    api_key_id      UUID REFERENCES api_keys(id) ON DELETE SET NULL,
    key_source      VARCHAR(32)  NOT NULL CHECK (key_source IN ('DB_KEY', 'ENV_PILOT')),
    endpoint        VARCHAR(255) NOT NULL,
    method          VARCHAR(16)  NOT NULL,
    status_code     SMALLINT,
    billing_period  VARCHAR(16)  NOT NULL,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_api_usage_logs_key_period ON api_usage_logs(api_key_id, billing_period);
CREATE INDEX IF NOT EXISTS idx_api_usage_logs_period_source ON api_usage_logs(billing_period, key_source);
