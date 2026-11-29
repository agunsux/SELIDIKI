// data/FraudDataCollector.js
/**
 * FraudDataCollector — Non-Blocking Append-Only Intelligence Layer
 *
 * - Asynchronously logs every entity lookup to `lookup_logs`
 * - Asynchronously logs every scam-text signal to `fraud_signals`
 * - Guaranteed non-blocking & fault-isolated: logging errors NEVER fail or stall user requests
 * - Delegates all persistence strictly through repositories/index.js
 */

const { v4: uuidv4 } = require('uuid');
const { intelligenceCollectorRepo } = require('../repositories');
const logger = require('../utils/logger');

class FraudDataCollector {
  /**
   * Append a lookup event to lookup_logs.
   * Fault-tolerant: catches internal errors and never throws to callers.
   */
  static async logLookup(payload, repoOverride = null) {
    const repo = repoOverride || intelligenceCollectorRepo;
    try {
      const record = await repo.insertLookupLog(payload);
      return { logged: true, id: record.id, record };
    } catch (err) {
      logger.warn?.('fraud_collector_lookup_error', { error: err.message });
      return { logged: false, error: err.message };
    }
  }

  /**
   * Fire-and-forget non-blocking lookup logging (returns immediately without blocking response).
   */
  static recordLookupAsync(payload, repoOverride = null) {
    Promise.resolve()
      .then(() => FraudDataCollector.logLookup(payload, repoOverride))
      .catch(() => {});
  }

  /**
   * Append a scam-text analysis signal to fraud_signals.
   * Fault-tolerant: catches internal errors and never throws to callers.
   */
  static async logFraudSignal(payload, repoOverride = null) {
    const repo = repoOverride || intelligenceCollectorRepo;
    try {
      const record = await repo.insertFraudSignal(payload);
      return { logged: true, id: record.id, record };
    } catch (err) {
      logger.warn?.('fraud_collector_signal_error', { error: err.message });
      return { logged: false, error: err.message };
    }
  }

  /**
   * Fire-and-forget non-blocking fraud signal logging.
   */
  static recordFraudSignalAsync(payload, repoOverride = null) {
    Promise.resolve()
      .then(() => FraudDataCollector.logFraudSignal(payload, repoOverride))
      .catch(() => {});
  }

  static async getLookupLogs(lookupHash, limit = 50) {
    return intelligenceCollectorRepo.getLookupLogsByHash(lookupHash, limit);
  }

  static async getFraudSignals(options = {}) {
    return intelligenceCollectorRepo.getFraudSignals(options);
  }

  // ── Backward-compatible methods preserved for existing intelligence tests/routes ──
  static async collectReportEvent(params) {
    const event = {
      id: uuidv4(),
      event_type: 'report',
      report_id: params.reportId,
      entity_type: params.entityType,
      normalized_entity: params.normalizedEntity,
      hash: params.hash,
      risk_score: params.riskScore,
      confidence: params.confidence,
      category: params.category,
      reporter_hash: params.reporterHash,
      evidence_url: params.evidenceUrl,
      description: params.description ? params.description.slice(0, 1000) : null,
      timestamp: new Date().toISOString(),
    };
    return intelligenceCollectorRepo.insertLegacyFraudEvent(event);
  }

  static async getEventsByHash(hash) {
    return intelligenceCollectorRepo.getLegacyEventsByHash(hash);
  }

  static async getEventsByType(eventType, limit = 100) {
    return intelligenceCollectorRepo.getLegacyEventsByType(eventType, limit);
  }

  static async countEventsByHash(hash) {
    return intelligenceCollectorRepo.countLegacyEventsByHash(hash);
  }

  static async _ensureTable() {
    return intelligenceCollectorRepo.ensureLegacyFraudEventsTable();
  }
}

module.exports = FraudDataCollector;
