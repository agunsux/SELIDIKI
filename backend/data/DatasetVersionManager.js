// data/DatasetVersionManager.js
// Manages versioned snapshots of the verified fraud dataset for training and evaluation.

const { v4: uuidv4 } = require('uuid');
const db = require('../utils/db');

class DatasetVersionManager {
  /**
   * Create a new dataset version from current verified reports.
   * @param {Object} params
   * @param {string} params.version - Semantic version label (e.g., 'v1.0.0')
   * @param {string} params.description - Description of this version
   * @param {Array} params.reportIds - Report IDs to include in this snapshot
   * @returns {Promise<Object>} The created version record
   */
  static async createVersion(params) {
    const record = {
      id: uuidv4(),
      version: params.version,
      description: params.description || '',
      report_count: params.reportIds ? params.reportIds.length : 0,
      report_ids: params.reportIds || [],
      status: 'building',
      created_at: new Date().toISOString(),
    };

    const query = `
      INSERT INTO dataset_versions (id, version, description, report_count,
        report_ids, status, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
    `;
    const values = [
      record.id, record.version, record.description, record.report_count,
      JSON.stringify(record.report_ids), record.status, record.created_at,
    ];

    try {
      await db.query(query, values);
    } catch (err) {
      if (err.code === '42P01' || err.message.includes('does not exist')) {
        await DatasetVersionManager._ensureTable();
        await db.query(query, values);
      } else {
        throw err;
      }
    }

    return record;
  }

  /**
   * Mark a dataset version as published.
   * @param {string} versionId
   * @param {Object} metrics - Training metrics (accuracy, precision, recall, etc.)
   * @returns {Promise<Object>}
   */
  static async publishVersion(versionId, metrics = {}) {
    const query = `
      UPDATE dataset_versions
      SET status = 'published', metrics = $1, published_at = NOW()
      WHERE id = $2
      RETURNING *
    `;
    const result = await db.query(query, [JSON.stringify(metrics), versionId]);
    return result.rows[0];
  }

  /**
   * Get the latest published version.
   * @returns {Promise<Object|null>}
   */
  static async getLatestPublished() {
    const query = `
      SELECT * FROM dataset_versions
      WHERE status = 'published'
      ORDER BY published_at DESC
      LIMIT 1
    `;
    const result = await db.query(query);
    return result.rows[0] || null;
  }

  /**
   * List all versions.
   * @param {number} limit
   * @returns {Promise<Array>}
   */
  static async listVersions(limit = 20) {
    const query = 'SELECT * FROM dataset_versions ORDER BY created_at DESC LIMIT $1';
    const result = await db.query(query, [limit]);
    return result.rows;
  }

  /**
   * Export a version's data as plain array of report summaries.
   * @param {string} versionId
   * @returns {Promise<Array>}
   */
  static async exportVersion(versionId) {
    const version = await DatasetVersionManager.getById(versionId);
    if (!version) return [];

    const query = 'SELECT * FROM fraud_events WHERE report_id = ANY($1)';
    const result = await db.query(query, [version.report_ids]);
    return result.rows;
  }

  /**
   * Get a version by ID.
   * @param {string} versionId
   * @returns {Promise<Object|null>}
   */
  static async getById(versionId) {
    const query = 'SELECT * FROM dataset_versions WHERE id = $1';
    const result = await db.query(query, [versionId]);
    return result.rows[0] || null;
  }

  static async _ensureTable() {
    const query = `
      CREATE TABLE IF NOT EXISTS dataset_versions (
        id UUID PRIMARY KEY,
        version VARCHAR(32) NOT NULL UNIQUE,
        description TEXT DEFAULT '',
        report_count INTEGER DEFAULT 0,
        report_ids JSONB DEFAULT '[]',
        status VARCHAR(32) DEFAULT 'building',
        metrics JSONB DEFAULT '{}',
        published_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_dataset_versions_status ON dataset_versions(status);
    `;
    await db.query(query);
  }
}

module.exports = DatasetVersionManager;