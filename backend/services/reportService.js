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
const parseQueueQuery = require('../utils/adminQueueQuery');
const { createHash, randomUUID } = require('node:crypto');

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
  static async seedInitialCases(cases, { synthetic }) {
    if (!Array.isArray(cases) || cases.length === 0) throw new ValidationError('Invalid seed cases');
    const namespace = synthetic ? 'DEMO' : 'LOCAL';
    const seen = new Set();
    const records = cases.flatMap(row => {
      const { id, phone, bankCode, account, category, province, description } = row || {};
      if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id) || seen.has(id) ||
          !VALID_CATEGORIES.includes(category) || typeof description !== 'string' ||
          !description.trim() || description.length > 2000 || typeof province !== 'string' ||
          !province.trim() || province.length > 64 || Boolean(bankCode) !== Boolean(account)) {
        throw new ValidationError('Invalid or duplicate seed case');
      }
      seen.add(id);
      if (synthetic && (!/^\+62811000000(?:0[1-9]|1\d|2[0-5])$/.test(phone) ||
          !/^(?:BCA|BRI|DANA)$/.test(bankCode) || !/^0{8,13}(?:0[1-9]|1\d|2[0-5])$/.test(account))) {
        throw new ValidationError('Invalid synthetic seed identifier');
      }
      const entries = [];
      if (phone) entries.push(EntityNormalizer.normalizePhone(phone));
      if (account) entries.push(EntityNormalizer.normalizeBankAccount(account, bankCode));
      if (!entries.length) throw new ValidationError('Seed case has no entity');
      return entries.map(entity => ({
        trackingId: `SEED-${namespace}-${createHash('sha256').update(`${id}:${entity.type}`).digest('hex').slice(0, 40)}`,
        entityType: entity.type,
        lookupHash: entity.lookupHash,
        bankCode: entity.bankCode,
        maskedDisplay: entity.maskedDisplay,
        reporterId: EntityNormalizer.computeScopedHash('seed-reporter', `${namespace}:${id}`),
        category,
        province: province.trim(),
        description: description.trim(),
        evidence: { source: synthetic ? 'synthetic_demo' : 'local_curated', synthetic },
      }));
    });
    const result = await communityReportRepo.insertSeedReports(records, entityRepo);
    return { cases: cases.length, ...result };
  }

  static async listForModeration(query) {
    return communityReportRepo.listForModeration(parseQueueQuery(query, ['PENDING', 'APPROVED', 'REJECTED']));
  }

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
    reporterSession,
    createdAt = null,
    hashOnly = false,
    linkedEntities = null,
    caseGroupId = null,
    sourceLabel = null,
    evidenceSummary = null,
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
    const directoryMaskedValue = hashOnly
      ? normalized.type
      : EntityNormalizer.formatDirectoryMask(normalized.type, normalized.canonical, normalized.bankCode);

    // Optional linked entities (1-step multi-entity scam report sharing case_group_id)
    const normalizedLinked = [];
    if (Array.isArray(linkedEntities) && linkedEntities.length > 0) {
      if (linkedEntities.length > 5) {
        throw new UnprocessableEntityError(
          'Maksimal 5 entitas terkait dalam satu laporan.',
          'TOO_MANY_LINKED_ENTITIES'
        );
      }
      const seenHashes = new Set([normalized.lookupHash]);
      for (const item of linkedEntities) {
        if (!item || typeof item !== 'object') continue;
        const itemVal = item.value ?? item.target ?? item.rawValue;
        if (!itemVal || !String(itemVal).trim()) continue;
        const normItem = EntityNormalizer.normalizeEntity({
          type: item.entityType || item.type,
          value: String(itemVal).trim(),
          bankCode: item.bankCode || item.bank_code || null,
        });
        if (!seenHashes.has(normItem.lookupHash)) {
          seenHashes.add(normItem.lookupHash);
          normalizedLinked.push(normItem);
        }
      }
    }

    const effectiveCaseGroupId = caseGroupId || (normalizedLinked.length > 0 ? randomUUID() : null);

    // Hash reporter identifier for privacy & deduplication
    const reporterHash = EntityNormalizer.computeScopedHash('reporter', String(reporterId));

    // Ensure entity exists (starts at risk_score = 0; untouched by PENDING reports)
    const entity = await entityRepo.findOrCreate({
      entityType: normalized.type,
      lookupHash: normalized.lookupHash,
      bankCode: normalized.bankCode,
      maskedDisplay: hashOnly ? normalized.type : normalized.maskedDisplay,
      maskedValue: directoryMaskedValue,
      caseGroupId: effectiveCaseGroupId,
    });

    const trackingId = `SLD-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

    // Insert strictly as PENDING; throws 409 ConflictError if duplicate active report exists
    const report = await communityReportRepo.insertPendingReport({
      trackingId,
      entityId: entity.id,
      reporterId: reporterHash,
      reporterSession,
      targetHash: normalized.lookupHash,
      targetType: normalized.type,
      bankCode: normalized.bankCode,
      category: normalizedCategory,
      description: description ? description.trim() : null,
      evidence: evidenceMetadata || null,
      evidenceUrl: evidenceRef || null,
      province: province ? String(province).trim() : null,
      confidence: 50,
      caseGroupId: effectiveCaseGroupId,
      linkedRole: 'primary',
      maskedValue: directoryMaskedValue,
      evidenceSummary: evidenceSummary ? String(evidenceSummary).trim().slice(0, 500) : null,
      sourceLabel: sourceLabel || 'community_report',
      createdAt,
    });

    const savedLinked = [];
    for (const normItem of normalizedLinked) {
      const linkedMasked = hashOnly
        ? normItem.type
        : EntityNormalizer.formatDirectoryMask(normItem.type, normItem.canonical, normItem.bankCode);
      const linkedEntity = await entityRepo.findOrCreate({
        entityType: normItem.type,
        lookupHash: normItem.lookupHash,
        bankCode: normItem.bankCode,
        maskedDisplay: hashOnly ? normItem.type : normItem.maskedDisplay,
        maskedValue: linkedMasked,
        caseGroupId: effectiveCaseGroupId,
      });
      try {
        const linkedTrackingId = `SLD-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
        const linkedReport = await communityReportRepo.insertPendingReport({
          trackingId: linkedTrackingId,
          entityId: linkedEntity.id,
          reporterId: reporterHash,
          reporterSession,
          targetHash: normItem.lookupHash,
          targetType: normItem.type,
          bankCode: normItem.bankCode,
          category: normalizedCategory,
          description: description ? description.trim() : null,
          evidence: {
            ...(evidenceMetadata && typeof evidenceMetadata === 'object' ? evidenceMetadata : {}),
            linkedToPrimaryReportId: report.id,
            caseGroupId: effectiveCaseGroupId,
          },
          evidenceUrl: evidenceRef || null,
          province: province ? String(province).trim() : null,
          confidence: 50,
          caseGroupId: effectiveCaseGroupId,
          linkedRole: 'linked',
          maskedValue: linkedMasked,
          evidenceSummary: evidenceSummary ? String(evidenceSummary).trim().slice(0, 500) : null,
          sourceLabel: sourceLabel || 'community_report',
          createdAt,
        });
        savedLinked.push({
          reportId: linkedReport.id,
          entityId: linkedEntity.id,
          type: normItem.type,
          bankCode: normItem.bankCode,
          maskedDisplay: linkedMasked,
          status: linkedReport.status,
        });
      } catch (err) {
        if (err?.code !== 'DUPLICATE_REPORT') throw err;
      }
    }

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
      ...(effectiveCaseGroupId ? { caseGroupId: effectiveCaseGroupId } : {}),
      ...(savedLinked.length > 0 ? { linkedEntities: savedLinked } : {}),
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
