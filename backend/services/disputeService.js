// services/disputeService.js
/**
 * DisputeService — Handles UU PDP right-to-dispute submissions & admin resolutions.
 *
 * - Active disputes (OPEN / UNDER_REVIEW) surface in lookup responses via disputeStatus
 * - Resolving as RESOLVED_CLEARED atomically applies negative score adjustment/reset
 *   recorded in risk_score_history + moderation_audit_logs
 */
const { entityRepo, disputeRepo, moderationAuditRepo } = require('../repositories');
const EntityNormalizer = require('../utils/entityNormalizer');
const { ValidationError, UnprocessableEntityError } = require('../utils/errors');
const parseQueueQuery = require('../utils/adminQueueQuery');

class DisputeService {
  static async listForModeration(query) {
    return disputeRepo.listForModeration(parseQueueQuery(query, ['OPEN', 'UNDER_REVIEW']));
  }

  static async submitDispute({
    entityType,
    type,
    value,
    bankCode = null,
    claimantContact,
    reason,
    evidenceRef = null,
  }) {
    if (!claimantContact || typeof claimantContact !== 'string' || claimantContact.trim().length < 4) {
      throw new ValidationError(
        'Field "claimantContact" wajib diisi (minimal 4 karakter)',
        'INVALID_CLAIMANT_CONTACT'
      );
    }

    if (!reason || typeof reason !== 'string' || reason.trim().length === 0) {
      throw new ValidationError('Field "reason" wajib diisi', 'MISSING_REASON');
    }

    if (reason.trim().length < 10) {
      throw new UnprocessableEntityError(
        'Alasan sanggahan minimal 10 karakter agar dapat ditinjau',
        'REASON_TOO_SHORT'
      );
    }

    const normalized = EntityNormalizer.normalizeEntity({
      type: entityType || type,
      value,
      bankCode,
    });

    const entity = await entityRepo.findOrCreate({
      entityType: normalized.type,
      lookupHash: normalized.lookupHash,
      bankCode: normalized.bankCode,
      maskedDisplay: normalized.maskedDisplay,
    });

    // UU PDP minimization: never store raw claimant contact; store deterministic HMAC hash
    const claimantContactHash = EntityNormalizer.computeScopedHash(
      'claimant',
      claimantContact.trim().toLowerCase()
    );

    const dispute = await disputeRepo.createDispute({
      entityId: entity.id,
      claimantContactHash,
      reason: reason.trim(),
      evidenceRef: evidenceRef ? String(evidenceRef).trim() : null,
    });

    return {
      disputeId: dispute.id,
      entityId: entity.id,
      status: dispute.status,
      entity: {
        type: normalized.type,
        bankCode: normalized.bankCode,
        maskedDisplay: normalized.maskedDisplay,
      },
      createdAt: dispute.createdAt,
    };
  }

  static async resolveDispute(disputeId, {
    status,
    adminNote = '',
    moderatorId = 'admin',
    adjustmentDelta = null,
  }) {
    return disputeRepo.resolveDispute(
      disputeId,
      { status, adminNote, moderatorId, adjustmentDelta },
      entityRepo,
      moderationAuditRepo
    );
  }

  static async getEntityDisputeStatus(entityId) {
    return disputeRepo.getEntityDisputeStatus(entityId);
  }

  static async listByEntity(entityId) {
    return disputeRepo.listByEntity(entityId);
  }
}

module.exports = DisputeService;
