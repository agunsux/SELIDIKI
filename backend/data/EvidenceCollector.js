// data/EvidenceCollector.js
// Append-only collector for evidence items attached to fraud reports.

const { v4: uuidv4 } = require('uuid');
const db = require('../utils/db');

class EvidenceCollector {
  /**
   * Store an evidence item (append-only).
   * @param {Object} params
   * @param {string} params.reportId - Associated report tracking ID
   * @param {string} params.evidenceType - 'image' | 'pdf' | 'screenshot' | 'link'
   * @param {string} params.fileUrl - URL to stored evidence
   * @param {string} params.filename - Original filename
   * @param {number} params.fileSize - File size in bytes
   * @param {string} params.uploadedBy - Reporter/user hash
   * @param {Object} params.metadata - Additional metadata (e.g., OCR text, hash)
   * @returns {Promise<Object>} The stored evidence record
   */
  static async storeEvidence(params) {
    const record = {
      id: uuidv4(),
      report_id: params.reportId,
      evidence_type: params.evidenceType,
      file_url: params.fileUrl,
      filename: params.filename,
      file_size: params.fileSize || 0,
      uploaded_by: params.uploadedBy,
      metadata: params.metadata || {},
      verification_status: 'pending',
      created_at: new Date().toISOString(),
    };

    const query = `
      INSERT INTO evidence_items (id, report_id, evidence_type, file_url, filename,
        file_size, uploaded_by, metadata, verification_status, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
    `;
    const values = [
      record.id, record.report_id, record.evidence_type, record.file_url,
      record.filename, record.file_size, record.uploaded_by,
      JSON.stringify(record.metadata), record.verification_status, record.created_at,
    ];

    try {
      await db.query(query, values);
    } catch (err) {
      if (err.code === '42P01' || err.message.includes('does not exist')) {
        await EvidenceCollector._ensureTable();
        await db.query(query, values);
      } else {
        throw err;
      }
    }

    return record;
  }

  /**
   * Get evidence items for a report.
   * @param {string} reportId
   * @returns {Promise<Array>}
   */
  static async getEvidenceByReport(reportId) {
    const query = 'SELECT * FROM evidence_items WHERE report_id = $1 ORDER BY created_at ASC';
    const result = await db.query(query, [reportId]);
    return result.rows;
  }

  /**
   * Update verification status of an evidence item.
   * @param {string} evidenceId
   * @param {string} status - 'pending' | 'verified' | 'rejected' | 'needs_review'
   * @param {string} reviewedBy - Moderator identifier
   * @returns {Promise<Object>}
   */
  static async updateVerificationStatus(evidenceId, status, reviewedBy) {
    const query = `
      UPDATE evidence_items
      SET verification_status = $1, reviewed_by = $2, reviewed_at = NOW()
      WHERE id = $3
      RETURNING *
    `;
    const result = await db.query(query, [status, reviewedBy, evidenceId]);
    return result.rows[0];
  }

  /**
   * Count evidence items by verification status.
   * @param {string} status
   * @returns {Promise<number>}
   */
  static async countByStatus(status) {
    const query = 'SELECT COUNT(*) FROM evidence_items WHERE verification_status = $1';
    const result = await db.query(query, [status]);
    return parseInt(result.rows[0].count, 10);
  }

  static async _ensureTable() {
    const query = `
      CREATE TABLE IF NOT EXISTS evidence_items (
        id UUID PRIMARY KEY,
        report_id VARCHAR(64) NOT NULL,
        evidence_type VARCHAR(32) NOT NULL,
        file_url TEXT NOT NULL,
        filename VARCHAR(255),
        file_size BIGINT DEFAULT 0,
        uploaded_by VARCHAR(128),
        metadata JSONB DEFAULT '{}',
        verification_status VARCHAR(32) DEFAULT 'pending',
        reviewed_by VARCHAR(128),
        reviewed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_evidence_report ON evidence_items(report_id);
      CREATE INDEX IF NOT EXISTS idx_evidence_status ON evidence_items(verification_status);
    `;
    await db.query(query);
  }
}

module.exports = EvidenceCollector;