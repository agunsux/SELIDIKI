-- db/migrations/007_chat_bot_channels.sql
-- Additive PostgreSQL schema parity for SELIDIKI v1.2 Telegram & WhatsApp Cloud API Bots
-- Enforces strict idempotency and UU PDP data minimization (HMAC-SHA256 sender_hash only).

CREATE TABLE IF NOT EXISTS bot_processed_events (
    event_key   VARCHAR(128) PRIMARY KEY,
    channel     VARCHAR(32)  NOT NULL CHECK (channel IN ('TELEGRAM', 'WHATSAPP')),
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bot_processed_events_channel_created
    ON bot_processed_events(channel, created_at DESC);

CREATE TABLE IF NOT EXISTS bot_usage_logs (
    id              BIGSERIAL    PRIMARY KEY,
    channel         VARCHAR(32)  NOT NULL CHECK (channel IN ('TELEGRAM', 'WHATSAPP')),
    sender_hash     VARCHAR(128) NOT NULL,
    action_type     VARCHAR(32)  NOT NULL
                    CHECK (action_type IN ('ENTITY_CHECK', 'SCAM_ANALYZE', 'HELP', 'QUOTA_BLOCKED')),
    billing_period  VARCHAR(16)  NOT NULL,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bot_usage_logs_sender_period
    ON bot_usage_logs(channel, sender_hash, billing_period);

CREATE INDEX IF NOT EXISTS idx_bot_usage_logs_period_channel_action
    ON bot_usage_logs(billing_period, channel, action_type);
