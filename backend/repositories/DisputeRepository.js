// repositories/DisputeRepository.js
/**
 * DisputeRepository — Manages entity disputes and atomic RESOLVED_CLEARED adjustments.
 */
const { v4: uuidv4 } = require('uuid');
const sqliteDb = require('./sqliteDb');
const { NotFoundError, ValidationError } = require('../utils/errors');

const VALID_DISPUTE_STATUSES = ['OPEN', 'UNDER_REVIEW', 'RESOLVED_CLEARED', 'REJECTED'];

class DisputeRepository {
  async listForModeration({ status, limit }) {
    const db = await sqliteDb.ensureReady();
    const rows = await db('disputes as d')
      .leftJoin('entities as e', 'e.id', 'd.entity_id')
      .select('d.id', 'd.entity_id', 'e.entity_type', 'e.bank_code', 'e.masked_display',
        'd.status', 'd.reason', 'd.evidence_ref', 'd.created_at')
      .where('d.status', status)
      .orderBy([{ column: 'd.created_at', order: 'desc' }, { column: 'd.id', order: 'desc' }])
      .limit(limit);
    return rows.map(row => ({
      id: row.id,
      entity: { id: row.entity_id, type: row.entity_type, bankCode: row.bank_code, maskedDisplay: row.masked_display },
      status: row.status,
      reason: row.reason,
      evidence_ref: row.evidence_ref,
      created_at: row.created_at,
    }));
  }

  async createDispute({ entityId, claimantContactHash, reason, evidenceRef = null }, trx = null) {
    const db = trx || (await sqliteDb.ensureReady());
    const now = new Date().toISOString();
    const record = {
      id: uuidv4(),
      entity_id: entityId,
      claimant_contact_hash: claimantContactHash,
      reason: String(reason).trim().slice(0, 2000),
      evidence_ref: evidenceRef || null,
      status: 'OPEN',
      admin_note: null,
      created_at: now,
      updated_at: now,
    };
    await db('disputes').insert(record);
    return this._mapDispute(record);
  }

  async findById(id, trx = null) {
    const db = trx || (await sqliteDb.ensureReady());
    const row = await db('disputes').where({ id }).first();
    return row ? this._mapDispute(row) : null;
  }

  async listByEntity(entityId) {
    const db = await sqliteDb.ensureReady();
    const rows = await db('disputes')
      .where({ entity_id: entityId })
      .orderBy('updated_at', 'desc');
    return rows.map((r) => this._mapDispute(r));
  }

  async getStatusCounts() {
    const db = await sqliteDb.ensureReady();
    const rows = await db('disputes')
      .select(db.raw("UPPER(COALESCE(status, 'OPEN')) as status_norm"))
      .count('* as cnt')
      .groupBy('status_norm');
    const counts = { open: 0, underReview: 0, resolvedCleared: 0, rejected: 0 };
    for (const row of rows) {
      const n = Number(row.cnt || 0);
      if (row.status_norm === 'OPEN') counts.open += n;
      else if (row.status_norm === 'UNDER_REVIEW') counts.underReview += n;
      else if (row.status_norm === 'RESOLVED_CLEARED') counts.resolvedCleared += n;
      else if (row.status_norm === 'REJECTED') counts.rejected += n;
    }
    return counts;
  }

  /**
   * Determine surfaceable disputeStatus for entity lookup responses:
   * NONE | OPEN | UNDER_REVIEW | RESOLVED_CLEARED
   */
  async getEntityDisputeStatus(entityId) {
    if (!entityId) return 'NONE';
    const db = await sqliteDb.ensureReady();
    const rows = await db('disputes')
      .where({ entity_id: entityId })
      .orderBy('updated_at', 'desc');

    if (rows.length === 0) return 'NONE';
    if (rows.some((r) => r.status === 'UNDER_REVIEW')) return 'UNDER_REVIEW';
    if (rows.some((r) => r.status === 'OPEN')) return 'OPEN';

    const latestNonRejected = rows.find((r) => r.status !== 'REJECTED');
    if (latestNonRejected && latestNonRejected.status === 'RESOLVED_CLEARED') {
      return 'RESOLVED_CLEARED';
    }
    return 'NONE';
  }

  /**
   * Update dispute status. When transitioning to RESOLVED_CLEARED, atomically applies
   * a negative score adjustment/reset recorded in risk_score_history + audit log.
   */
  async resolveDispute(disputeId, {
    status,
    adminNote = '',
    moderatorId = 'admin',
    adjustmentDelta = null,
  }, entityRepo, auditRepo) {
    const normalizedStatus = String(status || '').toUpperCase();
    if (!VALID_DISPUTE_STATUSES.includes(normalizedStatus)) {
      throw new ValidationError(
        `Status sanggahan tidak valid: ${status}`,
        'INVALID_DISPUTE_STATUS'
      );
    }

    const db = await sqliteDb.ensureReady();
    return db.transaction(async (trx) => {
      const dispute = await trx('disputes').where({ id: disputeId }).first();
      if (!dispute) {
        throw new NotFoundError(`Sanggahan tidak ditemukan: ${disputeId}`, 'DISPUTE_NOT_FOUND');
      }

      const now = new Date().toISOString();
      await trx('disputes')
        .where({ id: disputeId })
        .update({
          status: normalizedStatus,
          admin_note: adminNote || null,
          updated_at: now,
        });

      let scoreUpdate = null;
      if (normalizedStatus === 'RESOLVED_CLEARED') {
        const entity = await entityRepo.findById(dispute.entity_id, trx);
        if (entity) {
          const delta =
            typeof adjustmentDelta === 'number' && Number.isFinite(adjustmentDelta)
              ? -Math.abs(adjustmentDelta)
              : -entity.riskScore;
          scoreUpdate = await entityRepo.accumulateScore(
            dispute.entity_id,
            delta,
            {
              reason: adminNote || `Sanggahan ${dispute.id} diselesaikan (RESOLVED_CLEARED)`,
              sourceType: 'DISPUTE_CLEARED',
              sourceRefId: dispute.id,
            },
            trx
          );
        }
      }

      const auditEntry = await auditRepo.insert(
        {
          action: `DISPUTE_${normalizedStatus}`,
          actorId: moderatorId,
          targetType: 'dispute',
          targetId: dispute.id,
          details: {
            entityId: dispute.entity_id,
            previousStatus: dispute.status,
            newStatus: normalizedStatus,
            adminNote: adminNote || null,
            scoreUpdate: scoreUpdate
              ? {
                  previousScore: scoreUpdate.previousScore,
                  delta: scoreUpdate.delta,
                  newScore: scoreUpdate.newScore,
                }
              : null,
          },
        },
        trx
      );

      const updated = await trx('disputes').where({ id: disputeId }).first();
      return {
        dispute: this._mapDispute(updated),
        scoreUpdate,
        auditEntry,
      };
    });
  }

  _mapDispute(row) {
    return {
      id: row.id,
      entityId: row.entity_id,
      claimantContactHash: row.claimant_contact_hash,
      reason: row.reason,
      evidenceRef: row.evidence_ref || null,
      status: row.status,
      adminNote: row.admin_note || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}

module.exports = new DisputeRepository();
