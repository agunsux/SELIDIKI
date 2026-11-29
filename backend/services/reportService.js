// services/reportService.js
/**
 * ReportService — Trust & Safety Gate for Community Fraud Reports & Moderation
 *
 * - All new reports enter with status = 'PENDING' (never immediately inflate risk scores)
 * - Enforces reporter deduplication (HTTP 409 on duplicate active report)
 * - Only moderator approval (APPROVED) triggers atomic accumulateScore() + audit trail
 */
const {
  entityRepo,
  communityReportRepo,
  moderationAuditRepo,
  reportRepo,
} = require('../repositories');
const EntityNormalizer = require('../utils/entityNormalizer');
const { ValidationError, UnprocessableEntityError } = require('../utils/errors');

const VALID_CATEGORIES = Object.freeze([
  'marketplace_scam',
  'fake_investment',
  'illegal_loan',
  'phishing',
  'fake_cs',
  'apk_malware',
  'romance_scam',
  'social_engineering',
  'dp_scam',
  'cod_scam',
  'other',
]);

const DEFAULT_APPROVAL_DELTA = 10;

class ReportService {
  /**
   * Submit a hardened v1 community report (status = 'PENDING', dedup enforced).
   */
  static async submitReport({
    entityType,
    type,
    value,
    bankCode = null,
    category,
    description = null,
    evidenceRef = null,
    evidenceMetadata = null,
    province = null,
    reporterId,
    createdAt = null,
  }) {
    if (!reporterId || String(reporterId).trim().length === 0) {
      throw new ValidationError('Identitas pelapor diperlukan', 'MISSING_REPORTER_ID');
    }

    if (!category || typeof category !== 'string') {
      throw new ValidationError('Field "category" wajib diisi', 'MISSING_CATEGORY');
    }

    const normalizedCategory = category.trim().toLowerCase();
    if (!VALID_CATEGORIES.includes(normalizedCategory)) {
      throw new UnprocessableEntityError(
        `Kategori tidak valid: "${category}". Pilihan valid: ${VALID_CATEGORIES.join(', ')}`,
        'INVALID_CATEGORY'
      );
    }

    if (description !== null && description !== undefined) {
      if (typeof description !== 'string') {
        throw new ValidationError('Field "description" harus berupa teks', 'INVALID_DESCRIPTION');
      }
      if (description.length > 2000) {
        throw new UnprocessableEntityError(
          'Deskripsi terlalu panjang (maksimal 2000 karakter)',
          'DESCRIPTION_TOO_LONG'
        );
      }
    }

    // Normalize entity (throws 400 ValidationError if malformed)
    const normalized = EntityNormalizer.normalizeEntity({
      type: entityType || type,
      value,
      bankCode,
    });

    // Hash reporter identifier for privacy & deduplication
    const reporterHash = EntityNormalizer.computeScopedHash('reporter', String(reporterId));

    // Ensure entity exists (starts at risk_score = 0; untouched by PENDING reports)
    const entity = await entityRepo.findOrCreate({
      entityType: normalized.type,
      lookupHash: normalized.lookupHash,
      bankCode: normalized.bankCode,
      maskedDisplay: normalized.maskedDisplay,
    });

    const trackingId = `SLD-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

    // Insert strictly as PENDING; throws 409 ConflictError if duplicate active report exists
    const report = await communityReportRepo.insertPendingReport({
      trackingId,
      entityId: entity.id,
      reporterId: reporterHash,
      targetHash: normalized.lookupHash,
      targetType: normalized.type,
      bankCode: normalized.bankCode,
      category: normalizedCategory,
      description: description ? description.trim() : null,
      evidence: evidenceMetadata || null,
      evidenceUrl: evidenceRef || null,
      province: province ? String(province).trim() : null,
      confidence: 50,
      createdAt,
    });

    return {
      reportId: report.id,
      trackingId: report.trackingId,
      entityId: entity.id,
      status: report.status, // 'PENDING'
      category: report.category,
      entity: {
        type: normalized.type,
        bankCode: normalized.bankCode,
        maskedDisplay: normalized.maskedDisplay,
      },
      submittedAt: report.createdAt,
    };
  }

  /**
   * Moderate a pending community report (APPROVED or REJECTED).
   * Only APPROVED triggers atomic score accumulation + audit log.
   */
  static async moderateReport(reportId, {
    status,
    moderatorId,
    note = '',
    scoreDelta = DEFAULT_APPROVAL_DELTA,
    reason = null,
    onBeforeHistoryInsert = null,
  }) {
    if (!status || typeof status !== 'string') {
      throw new ValidationError('Field "status" wajib diisi (APPROVED atau REJECTED)', 'MISSING_STATUS');
    }

    const numericDelta = Number(scoreDelta);
    if (!Number.isFinite(numericDelta) || numericDelta <= 0 || numericDelta > 100) {
      throw new UnprocessableEntityError(
        'scoreDelta harus berupa angka antara 1 sampai 100',
        'INVALID_SCORE_DELTA'
      );
    }

    const result = await communityReportRepo.moderateReport(
      reportId,
      {
        status,
        moderatorId: moderatorId || 'admin',
        note,
        scoreDelta: numericDelta,
        reason,
        onBeforeHistoryInsert,
      },
      entityRepo,
      moderationAuditRepo
    );

    return result;
  }

  /**
   * Direct atomic score accumulation wrapper (preserves repository boundary).
   */
  static async accumulateScore(entityId, delta, metadata) {
    return entityRepo.accumulateScore(entityId, delta, metadata);
  }

  static async getScoreHistory(entityId, limit = 50) {
    return entityRepo.getScoreHistory(entityId, limit);
  }

  static async getReportById(reportId) {
    return communityReportRepo.findById(reportId);
  }

  static async getAuditLogsForReport(reportId) {
    return moderationAuditRepo.findByTarget('fraud_report', String(reportId));
  }

  static async findApprovedTrending({ limit = 10, category = null } = {}) {
    return communityReportRepo.findTrending({ limit, category });
  }

  // ── Legacy /api/v1/report compatibility (preserves routes -> services -> repositories) ──
  static async submitLegacyReport(payload) {
    return reportRepo.insert(payload);
  }

  static async findLegacyTrending({ limit = 10, category }) {
    return reportRepo.findTrending({ limit, category });
  }
}

ReportService.VALID_CATEGORIES = VALID_CATEGORIES;
ReportService.DEFAULT_APPROVAL_DELTA = DEFAULT_APPROVAL_DELTA;

module.exports = ReportService;
