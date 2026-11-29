// data/LookupEventCollector.js
// Append-only collector for lookup events.
// Every lookup produces an immutable event recording the full context.

const { v4: uuidv4 } = require('uuid');
const db = require('../utils/db');

class LookupEventCollector {
  /**
   * Record a lookup event (append-only).
   * @param {Object} params
   * @param {string} params.lookupId - Unique lookup identifier
   * @param {string} params.entityType - 'phone' | 'account' | 'domain' | 'whatsapp'
   * @param {string} params.normalizedEntity - Normalized entity value
   * @param {string} params.hash - Entity hash
   * @param {number} params.riskScore - Risk score returned
   * @param {number} params.confidence - Confidence score returned
   * @param {Array} params.matchedProfiles - Array of matched profile summaries
   * @param {number} params.responseTime - Response time in ms
   * @param {string} params.provider - Data provider used
   * @param {string} params.appVersion - App version making the lookup
   * @returns {Promise<Object>} The stored event
   */
  static async recordLookup(params) {
    const event = {
      id: uuidv4(),
      lookup_id: params.lookupId,
      entity_type: params.entityType,
      normalized_entity: params.normalizedEntity,
      hash: params.hash,
      risk_score: params.riskScore,
      confidence: params.confidence,
      matched_profiles: params.matchedProfiles || [],
      response_time_ms: params.responseTime,
      provider: params.provider,
      app_version: params.appVersion,
      timestamp: new Date().toISOString(),
    };

    const query = `
      INSERT INTO lookup_events (id, lookup_id, entity_type, normalized_entity, hash,
        risk_score, confidence, matched_profiles, response_time_ms, provider, app_version, timestamp)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
    `;
    const values = [
      event.id, event.lookup_id, event.entity_type, event.normalized_entity,
      event.hash, event.risk_score, event.confidence,
      JSON.stringify(event.matched_profiles), event.response_time_ms,
      event.provider, event.app_version, event.timestamp,
    ];

    try {
      await db.query(query, values);
    } catch (err) {
      if (err.code === '42P01' || err.message.includes('does not exist')) {
        await LookupEventCollector._ensureTable();
        await db.query(query, values);
      } else {
        throw err;
      }
    }

    return event;
  }

  /**
   * Get lookup history for an entity.
   * @param {string} hash - Entity hash
   * @param {number} limit
   * @returns {Promise<Array>}
   */
  static async getLookupsByHash(hash, limit = 50) {
    const query = 'SELECT * FROM lookup_events WHERE hash = $1 ORDER BY timestamp DESC LIMIT $2';
    const result = await db.query(query, [hash, limit]);
    return result.rows;
  }

  /**
   * Get aggregate stats for an entity.
   * @param {string} hash
   * @returns {Promise<Object>}
   */
  static async getLookupStats(hash) {
    const query = `
      SELECT
        COUNT(*) AS total_lookups,
        AVG(response_time_ms)::NUMERIC(10,2) AS avg_response_time,
        MAX(timestamp) AS last_lookup,
        AVG(risk_score)::NUMERIC(5,2) AS avg_risk_score,
        COUNT(DISTINCT provider) AS provider_count
      FROM lookup_events WHERE hash = $1
    `;
    const result = await db.query(query, [hash]);
    return result.rows[0] || { total_lookups: 0, avg_response_time: 0, last_lookup: null, avg_risk_score: 0, provider_count: 0 };
  }

  static async _ensureTable() {
    const query = `
      CREATE TABLE IF NOT EXISTS lookup_events (
        id UUID PRIMARY KEY,
        lookup_id VARCHAR(64) NOT NULL,
        entity_type VARCHAR(16),
        normalized_entity TEXT,
        hash VARCHAR(128),
        risk_score NUMERIC(5,2) DEFAULT 0,
        confidence NUMERIC(5,2) DEFAULT 0,
        matched_profiles JSONB DEFAULT '[]',
        response_time_ms INTEGER DEFAULT 0,
        provider VARCHAR(64),
        app_version VARCHAR(32),
        timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_lookup_events_hash ON lookup_events(hash);
      CREATE INDEX IF NOT EXISTS idx_lookup_events_ts ON lookup_events(timestamp);
      CREATE INDEX IF NOT EXISTS idx_lookup_events_lookup_id ON lookup_events(lookup_id);
    `;
    await db.query(query);
  }
}

module.exports = LookupEventCollector;