// repositories/IntelligenceCollectorRepository.js
/**
 * IntelligenceCollectorRepository — Append-only persistence for lookup_logs and fraud_signals
 * (plus backward-compatible fraud_events queries for legacy intelligence routes).
 */
const { v4: uuidv4 } = require('uuid');
const sqliteDb = require('./sqliteDb');
const pgDb = require('../utils/db');

class IntelligenceCollectorRepository {
  async insertLookupLog({
    queryId,
    entityId = null,
    entityType,
    lookupHash,
    riskScore = 0,
    riskLabel = null,
    cacheHit = false,
    actorHash = null,
    metadata = null,
  }) {
    const db = await sqliteDb.ensureReady();
    const record = {
      id: uuidv4(),
      query_id: queryId || uuidv4(),
      entity_id: entityId || null,
      entity_type: entityType || 'UNKNOWN',
      lookup_hash: lookupHash,
      risk_score: Number(riskScore) || 0,
      risk_label: riskLabel || null,
      cache_hit: cacheHit ? 1 : 0,
      actor_hash: actorHash || null,
      metadata: metadata ? JSON.stringify(metadata) : null,
      created_at: new Date().toISOString(),
    };

    await db('lookup_logs').insert(record);
    return record;
  }

  async getLookupLogsByHash(lookupHash, limit = 50) {
    const db = await sqliteDb.ensureReady();
    return db('lookup_logs')
      .where({ lookup_hash: lookupHash })
      .orderBy('created_at', 'desc')
      .limit(limit);
  }

  async countLookupLogsByHash(lookupHash) {
    const db = await sqliteDb.ensureReady();
    const row = await db('lookup_logs').where({ lookup_hash: lookupHash }).count('* as cnt').first();
    return Number(row?.cnt || 0);
  }

  async getLookupCounts(sinceIso) {
    const db = await sqliteDb.ensureReady();
    const [totalRow, sinceRow] = await Promise.all([
      db('lookup_logs').count('* as cnt').first(),
      db('lookup_logs').where('created_at', '>=', sinceIso).count('* as cnt').first(),
    ]);
    return {
      total: Number(totalRow?.cnt || 0),
      sinceCount: Number(sinceRow?.cnt || 0),
    };
  }

  async insertFraudSignal({
    queryId = null,
    signalType,
    source = 'scam_analyzer',
    riskScore = 0,
    extractedEntities = [],
    signals = [],
    textHash = null,
  }) {
    const db = await sqliteDb.ensureReady();
    const record = {
      id: uuidv4(),
      query_id: queryId || uuidv4(),
      signal_type: signalType || 'SCAM_TEXT_ANALYSIS',
      source: source || 'scam_analyzer',
      risk_score: Number(riskScore) || 0,
      extracted_entities: JSON.stringify(extractedEntities || []),
      signals_json: JSON.stringify(signals || []),
      text_hash: textHash || null,
      created_at: new Date().toISOString(),
    };

    await db('fraud_signals').insert(record);
    return record;
  }

  async getFraudSignals({ signalType = null, limit = 50 } = {}) {
    const db = await sqliteDb.ensureReady();
    let query = db('fraud_signals');
    if (signalType) {
      query = query.where({ signal_type: signalType });
    }
    return query.orderBy('created_at', 'desc').limit(limit);
  }

  // ── Legacy PG fraud_events support (preserves intelligence.js compatibility) ──
  async insertLegacyFraudEvent(event) {
    const query = `
      INSERT INTO fraud_events (id, event_type, report_id, entity_type, normalized_entity, hash,
        risk_score, confidence, category, reporter_hash, evidence_url, description, timestamp)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
    `;
    const values = [
      event.id, event.event_type, event.report_id, event.entity_type,
      event.normalized_entity, event.hash, event.risk_score, event.confidence,
      event.category, event.reporter_hash, event.evidence_url,
      event.description, event.timestamp,
    ];
    try {
      await pgDb.query(query, values);
    } catch (err) {
      if (err.code === '42P01' || (err.message && err.message.includes('does not exist'))) {
        await this.ensureLegacyFraudEventsTable();
        await pgDb.query(query, values);
      } else {
        throw err;
      }
    }
    return event;
  }

  async getLegacyEventsByHash(hash) {
    const result = await pgDb.query(
      'SELECT * FROM fraud_events WHERE hash = $1 ORDER BY timestamp ASC',
      [hash]
    );
    return result.rows;
  }

  async getLegacyEventsByType(eventType, limit = 100) {
    const result = await pgDb.query(
      'SELECT * FROM fraud_events WHERE event_type = $1 ORDER BY timestamp DESC LIMIT $2',
      [eventType, limit]
    );
    return result.rows;
  }

  async countLegacyEventsByHash(hash) {
    const result = await pgDb.query('SELECT COUNT(*) FROM fraud_events WHERE hash = $1', [hash]);
    return parseInt(result.rows[0].count, 10);
  }

  async ensureLegacyFraudEventsTable() {
    await pgDb.query(`
      CREATE TABLE IF NOT EXISTS fraud_events (
        id UUID PRIMARY KEY,
        event_type VARCHAR(32) NOT NULL,
        report_id VARCHAR(64),
        entity_type VARCHAR(16),
        normalized_entity TEXT,
        hash VARCHAR(128),
        risk_score NUMERIC(5,2) DEFAULT 0,
        confidence NUMERIC(5,2) DEFAULT 0,
        category VARCHAR(64),
        reporter_hash VARCHAR(128),
        evidence_url TEXT,
        description TEXT,
        timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_fraud_events_hash ON fraud_events(hash);
      CREATE INDEX IF NOT EXISTS idx_fraud_events_type ON fraud_events(event_type);
      CREATE INDEX IF NOT EXISTS idx_fraud_events_ts ON fraud_events(timestamp);
    `);
  }
}

module.exports = new IntelligenceCollectorRepository();
