// data/TrainingDatasetExporter.js
// Exports clean training datasets from verified fraud events for ML model training.

const db = require('../utils/db');

class TrainingDatasetExporter {
  /**
   * Export a training dataset with features for ML training.
   * Each record contains normalized features + label.
   *
   * @param {Object} params
   * @param {string} params.startDate - ISO date string for range start
   * @param {string} params.endDate - ISO date string for range end
   * @param {string} params.labelField - Which field to use as label ('risk_score', 'category', 'confidence')
   * @param {number} params.limit - Max records
   * @returns {Promise<Array>} Array of { features, label, meta }
   */
  static async exportForTraining(params = {}) {
    const { startDate, endDate, labelField = 'risk_score', limit = 5000 } = params;

    let query = `
      SELECT
        fe.id,
        fe.entity_type,
        fe.category,
        fe.risk_score,
        fe.confidence,
        fe.timestamp,
        fe.reporter_hash,
        COUNT(ev.id) AS evidence_count,
        (SELECT COUNT(*) FROM lookup_events le WHERE le.hash = fe.hash) AS lookup_count
      FROM fraud_events fe
      LEFT JOIN evidence_items ev ON ev.report_id = fe.report_id
      WHERE fe.event_type = 'report'
    `;
    const values = [];
    let paramIndex = 1;

    if (startDate) {
      query += ` AND fe.timestamp >= $${paramIndex++}`;
      values.push(startDate);
    }
    if (endDate) {
      query += ` AND fe.timestamp <= $${paramIndex++}`;
      values.push(endDate);
    }

    query += ` GROUP BY fe.id ORDER BY fe.timestamp DESC LIMIT $${paramIndex}`;
    values.push(limit);

    const result = await db.query(query, values);

    return result.rows.map(row => {
      const features = TrainingDatasetExporter._extractFeatures(row);
      const label = TrainingDatasetExporter._extractLabel(row, labelField);
      const meta = TrainingDatasetExporter._extractMeta(row);
      return { features, label, meta };
    });
  }

  /**
   * Export a summary of dataset statistics.
   * @returns {Promise<Object>}
   */
  static async getDatasetStats() {
    const query = `
      SELECT
        COUNT(*) AS total_events,
        COUNT(DISTINCT hash) AS unique_entities,
        COUNT(DISTINCT category) AS category_count,
        AVG(risk_score)::NUMERIC(5,2) AS avg_risk_score,
        AVG(confidence)::NUMERIC(5,2) AS avg_confidence,
        MIN(timestamp) AS earliest,
        MAX(timestamp) AS latest
      FROM fraud_events WHERE event_type = 'report'
    `;
    const result = await db.query(query);
    const stats = result.rows[0];

    // Category distribution
    const catQuery = `
      SELECT category, COUNT(*) AS count
      FROM fraud_events WHERE event_type = 'report' AND category IS NOT NULL
      GROUP BY category ORDER BY count DESC
    `;
    const catResult = await db.query(catQuery);
    stats.category_distribution = catResult.rows;

    return stats;
  }

  /**
   * Export data suitable for a ML pipeline (CSV-like rows as objects).
   * @param {Object} params
   * @returns {Promise<Array>}
   */
  static async exportFlat(params = {}) {
    const { startDate, endDate, limit = 5000 } = params;
    let query = `
      SELECT
        fe.id, fe.event_type, fe.report_id, fe.entity_type,
        fe.normalized_entity, fe.hash, fe.risk_score, fe.confidence,
        fe.category, fe.reporter_hash, fe.timestamp,
        COUNT(ev.id) AS evidence_count
      FROM fraud_events fe
      LEFT JOIN evidence_items ev ON ev.report_id = fe.report_id
      WHERE fe.event_type = 'report'
    `;
    const values = [];
    let paramIndex = 1;

    if (startDate) {
      query += ` AND fe.timestamp >= $${paramIndex++}`;
      values.push(startDate);
    }
    if (endDate) {
      query += ` AND fe.timestamp <= $${paramIndex++}`;
      values.push(endDate);
    }

    query += ` GROUP BY fe.id ORDER BY fe.timestamp DESC LIMIT $${paramIndex}`;
    values.push(limit);

    const result = await db.query(query, values);
    return result.rows;
  }

  /**
   * Extract numeric features from a row for ML.
   * @param {Object} row
   * @returns {Object}
   */
  static _extractFeatures(row) {
    return {
      evidence_count: parseInt(row.evidence_count) || 0,
      lookup_count: parseInt(row.lookup_count) || 0,
      has_reporter: row.reporter_hash ? 1 : 0,
      entity_type_phone: row.entity_type === 'phone' ? 1 : 0,
      entity_type_account: row.entity_type === 'account' ? 1 : 0,
      entity_type_domain: row.entity_type === 'domain' ? 1 : 0,
      confidence_score: parseFloat(row.confidence) || 0,
    };
  }

  /**
   * Extract the label value based on the label field.
   * @param {Object} row
   * @param {string} labelField
   * @returns {number|string}
   */
  static _extractLabel(row, labelField) {
    if (labelField === 'risk_score') return parseFloat(row.risk_score) || 0;
    if (labelField === 'confidence') return parseFloat(row.confidence) || 0;
    if (labelField === 'category') return row.category || 'unknown';
    return parseFloat(row.risk_score) || 0;
  }

  /**
   * Extract metadata for provenance tracking.
   * @param {Object} row
   * @returns {Object}
   */
  static _extractMeta(row) {
    return {
      id: row.id,
      entity_type: row.entity_type,
      timestamp: row.timestamp,
      hash: row.hash,
    };
  }
}

module.exports = TrainingDatasetExporter;