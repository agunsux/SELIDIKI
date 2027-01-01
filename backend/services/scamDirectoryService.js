// services/scamDirectoryService.js
/**
 * ScamDirectoryService — Public Curated Scam Directory & Admin Bulk Curated Importer.
 *
 * Strictly enforces:
 *  - DI boundary (routes -> services -> repositories -> db)
 *  - UU PDP No. 27/2022: PHONE & BANK_ACCOUNT returned ONLY in masked format
 *    ("0812-••••-8890", "BCA •••• 4821"); ZERO raw PII in responses or audit logs
 *  - Anti-defamation: factual status labels + disputeUrl on every item
 *  - Full-number search matches strictly by keyed HMAC-SHA256 hash
 */
const { createHash, randomUUID } = require('node:crypto');
const {
  scamDirectoryRepo,
  entityRepo,
  communityReportRepo,
  moderationAuditRepo,
} = require('../repositories');
const EntityNormalizer = require('../utils/entityNormalizer');
const ReportService = require('./reportService');
const { getDisputeUrl } = require('../utils/riskLabels');
const { ValidationError, UnprocessableEntityError } = require('../utils/errors');

const MAX_BULK_IMPORT_ITEMS = 500;
const ALLOWED_DIRECTORY_TYPES = new Set(['all', 'bank_account', 'phone', 'url_domain', 'illegal_entity']);

const CATEGORY_LABELS = Object.freeze({
  marketplace_scam: 'Penipuan Marketplace / Jual-Beli',
  fake_investment: 'Investasi Bodong / Tugas Deposit',
  illegal_loan: 'Pinjol Ilegal',
  pinjol_ilegal: 'Pinjol Ilegal',
  investasi_ilegal: 'Investasi Ilegal',
  gadai_ilegal: 'Gadai Ilegal',
  pbk_ilegal: 'PBK / Trading Ilegal',
  phishing: 'Phishing / Tautan Palsu',
  phishing_url: 'Phishing / Tautan Palsu',
  malware_url: 'Malware / Tautan Berbahaya',
  fake_cs: 'CS Palsu / Impersonasi',
  apk_malware: 'Malware .APK',
  romance_scam: 'Romance Scam',
  social_engineering: 'Rekayasa Sosial / OTP',
  dp_scam: 'Penipuan DP',
  cod_scam: 'Penipuan COD',
  other: 'Laporan Lainnya',
});

function mapPublicSource(row) {
  const sn = String(row.source_name || '').toLowerCase();
  const st = String(row.source_type || '').toLowerCase();
  if (sn === 'ojk_satgas_pasti') {
    return { source: 'ojk_satgas_pasti', statusLabel: 'Rilis Resmi Satgas PASTI OJK' };
  }
  if (sn === 'bappebti_illegal') {
    return { source: 'bappebti_illegal', statusLabel: 'Rilis Resmi Bappebti / Kemendag' };
  }
  if (sn === 'phishtank') {
    return { source: 'phishtank', statusLabel: 'Indikator Phishing Global (PhishTank)' };
  }
  if (sn === 'cert_pl_phishing') {
    return { source: 'cert_pl', statusLabel: 'Indikator Phishing Global (CERT.PL)' };
  }
  if (st === 'regulatory_list') {
    return { source: 'ojk_satgas_pasti', statusLabel: 'Rilis Resmi Regulator RI' };
  }
  return {
    source: 'community_verified',
    statusLabel: row.curated_label || 'Dilaporkan Komunitas — Terverifikasi Moderasi',
  };
}

function tryComputeExactLookupHash(rawQuery, filterType) {
  const q = String(rawQuery || '').trim();
  if (!q) return null;

  const bankMatch = q.match(
    /^(?:bank\s+)?(BCA|BRI|BNI|MANDIRI|BSI|BTN|CIMB(?:\s+NIAGA)?|PERMATA|SEABANK|JAGO|NEO(?:BANK)?|BLU|DANAMON|OCBC(?:\s+NISP)?|PANIN|MEGA|DANA|OVO|GOPAY|GO-PAY|SHOPEEPAY|SPAY|LINKAJA|ISAKU|SAKU)[\s:\-]+([0-9][0-9\s\-\.\(\)]{5,24}[0-9])$/i
  );
  if (bankMatch) {
    try {
      return EntityNormalizer.normalizeBankAccount(bankMatch[2], bankMatch[1]).lookupHash;
    } catch {
      return null;
    }
  }

  if (/^(?:\+62|62|0)[2-9][0-9\s\-\.\(\)]{6,18}[0-9]$/.test(q)) {
    try {
      return EntityNormalizer.normalizePhone(q).lookupHash;
    } catch {
      return null;
    }
  }

  if (filterType === 'url_domain' && /\./.test(q) && !/\s/.test(q)) {
    try {
      return EntityNormalizer.normalizeUrlOrDomain(q).lookupHash;
    } catch {
      return null;
    }
  }

  return null;
}

class ScamDirectoryService {
  static async listPublicDirectory({
    type = 'all',
    category = '',
    q = '',
    limit = 20,
    offset = 0,
    now = new Date(),
  } = {}) {
    const cleanType = ALLOWED_DIRECTORY_TYPES.has(String(type || '').toLowerCase())
      ? String(type).toLowerCase()
      : 'all';
    const cleanQuery = String(q || '').trim().slice(0, 160);
    const exactLookupHash = tryComputeExactLookupHash(cleanQuery, cleanType);
    // If query looks like a raw phone/bank number (digits), do NOT fall back to substring probing
    const looksLikeDigits = /^\+?[\d\s\-\.\(\)]{6,}$/.test(cleanQuery) ||
      /^(?:BCA|BRI|BNI|MANDIRI|BSI|BTN|CIMB|PERMATA|SEABANK|JAGO|NEO|BLU|DANAMON|OCBC|PANIN|MEGA|DANA|OVO|GOPAY|SHOPEEPAY|LINKAJA)\s+\d/i.test(cleanQuery);

    const safeLimit = Math.min(Math.max(Number.parseInt(String(limit), 10) || 20, 1), 50);
    const safeOffset = Math.max(Number.parseInt(String(offset), 10) || 0, 0);

    const { total, countsByType, items } = await scamDirectoryRepo.queryDirectory({
      type: cleanType,
      category,
      exactLookupHash,
      textQuery: exactLookupHash || looksLikeDigits ? '' : cleanQuery,
      limit: safeLimit,
      offset: safeOffset,
      now,
    });

    const disputeUrl = getDisputeUrl();
    const mapped = items.map((row) => {
      const entityTypeUpper = String(row.entity_type || '').toUpperCase();
      const maskedValue = EntityNormalizer.formatDirectoryMask(
        entityTypeUpper,
        row.masked_value || row.masked_display,
        row.bank_code
      );
      const { source, statusLabel } = mapPublicSource(row);
      const reportsCount = entityTypeUpper === 'BANK_ACCOUNT' || entityTypeUpper === 'PHONE'
        ? Math.max(1, Number(row.approved_reports_count || 0))
        : Number(row.approved_reports_count || 0) || 1;
      const categoryKey = String(row.primary_category || 'other').toLowerCase();

      return {
        id: row.id,
        entityType: entityTypeUpper.toLowerCase(),
        maskedValue,
        bankCode: row.bank_code || null,
        category: categoryKey,
        categoryLabel: CATEGORY_LABELS[categoryKey] || categoryKey,
        reportsCount,
        velocity24h: Number(row.velocity24h || 0),
        linkedEntitiesCount: Number(row.linkedEntitiesCount || 0),
        linkedEntityTypes: Array.isArray(row.linkedEntityTypes) ? row.linkedEntityTypes : [],
        source,
        statusLabel,
        riskScore: Number(row.risk_score || 0),
        updatedAt: row.last_reported_at || row.last_seen_at || row.updated_at,
        disputeUrl,
      };
    });

    return {
      total,
      limit: safeLimit,
      offset: safeOffset,
      type: cleanType,
      queryMatchedByHash: Boolean(exactLookupHash),
      countsByType,
      items: mapped,
      privacyNotice:
        'Sesuai UU PDP No. 27/2022, nomor HP/WhatsApp dan nomor rekening hanya disimpan sebagai keyed HMAC-SHA256 dan ditampilkan dalam format tersamar.',
      disclaimer:
        'Seluruh entri komunitas berstatus faktual hasil tinjauan moderasi atau rilis resmi regulator, bukan vonis hukum sepihak. Pemilik entitas berhak mengajukan sanggahan.',
    };
  }

  /**
   * Normalize, hash, mask, deduplicate, and import curated scam reports (CLI + /admin).
   * Returns aggregate summary with ZERO raw PII.
   */
  static async bulkImport(rawItems, {
    moderatorId = 'admin',
    defaultAutoApprove = false,
  } = {}) {
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      throw new ValidationError('Payload "items" wajib berupa array non-kosong.', 'EMPTY_IMPORT_BATCH');
    }
    if (rawItems.length > MAX_BULK_IMPORT_ITEMS) {
      throw new UnprocessableEntityError(
        `Maksimal ${MAX_BULK_IMPORT_ITEMS} item per batch impor.`,
        'IMPORT_BATCH_TOO_LARGE'
      );
    }

    const summary = {
      received: rawItems.length,
      inserted: 0,
      approved: 0,
      duplicatesSkipped: 0,
      failed: 0,
      errors: [],
      batchCaseGroupIds: [],
    };

    const batchId = randomUUID();
    const seenGroups = new Set();

    for (let i = 0; i < rawItems.length; i += 1) {
      const row = rawItems[i];
      try {
        if (!row || typeof row !== 'object') {
          throw new ValidationError('Format baris tidak valid');
        }
        const entityType = String(row.entityType || row.entity_type || row.type || '').trim();
        const rawValue = String(row.rawValue ?? row.raw_value ?? row.value ?? '').trim();
        const bankCode = row.bankCode || row.bank_code || null;
        const categoryRaw = String(row.category || 'other').trim().toLowerCase();
        const category = ReportService.VALID_CATEGORIES.includes(categoryRaw) ? categoryRaw : 'other';
        const sourceLabel = String(row.sourceLabel || row.source_label || 'curated_import').trim().slice(0, 64);
        const evidenceSummary = row.evidenceSummary || row.evidence_summary
          ? EntityNormalizer.redactForLogs(String(row.evidenceSummary || row.evidence_summary).trim()).slice(0, 400)
          : null;
        const reportedAt = row.reportedAt || row.reported_at || null;
        const autoApprove = row.autoApprove !== undefined ? Boolean(row.autoApprove) : Boolean(defaultAutoApprove);
        const caseGroupId = row.caseGroupId || row.case_group_id
          ? String(row.caseGroupId || row.case_group_id).trim().slice(0, 64)
          : null;
        const scoreDelta = Number.isFinite(Number(row.scoreDelta)) && Number(row.scoreDelta) >= 1 && Number(row.scoreDelta) <= 100
          ? Math.round(Number(row.scoreDelta))
          : 25;

        if (!entityType || !rawValue) {
          throw new ValidationError('entityType dan rawValue wajib diisi');
        }

        const norm = EntityNormalizer.normalizeEntity({
          type: entityType,
          value: rawValue,
          bankCode,
        });
        const maskedValue = EntityNormalizer.formatDirectoryMask(norm.type, norm.canonical, norm.bankCode);
        const reporterHash = EntityNormalizer.computeScopedHash(
          'curated-import-reporter',
          `${sourceLabel}:${createHash('sha256').update(norm.lookupHash).digest('hex').slice(0, 16)}`
        );

        const entity = await entityRepo.findOrCreate({
          entityType: norm.type,
          lookupHash: norm.lookupHash,
          bankCode: norm.bankCode,
          maskedDisplay: norm.maskedDisplay,
          maskedValue,
          caseGroupId,
        });

        const existing = await communityReportRepo.findActiveByEntityAndReporter(entity.id, reporterHash);
        if (existing) {
          summary.duplicatesSkipped += 1;
          continue;
        }

        const trackingId = `CUR-${batchId.slice(0, 8)}-${String(i + 1).padStart(4, '0')}`;
        const report = await communityReportRepo.insertPendingReport({
          trackingId,
          entityId: entity.id,
          reporterId: reporterHash,
          targetHash: norm.lookupHash,
          targetType: norm.type,
          bankCode: norm.bankCode,
          category,
          description: null,
          evidence: { source: sourceLabel, batchId, curated: true },
          evidenceUrl: null,
          province: row.province ? String(row.province).trim().slice(0, 64) : null,
          confidence: 80,
          caseGroupId,
          linkedRole: row.linkedRole === 'linked' ? 'linked' : 'primary',
          maskedValue,
          evidenceSummary,
          sourceLabel,
          createdAt: reportedAt && !Number.isNaN(Date.parse(reportedAt)) ? new Date(reportedAt).toISOString() : null,
        });
        summary.inserted += 1;
        if (caseGroupId) seenGroups.add(caseGroupId);

        if (autoApprove) {
          await communityReportRepo.moderateReport(
            report.id,
            {
              status: 'APPROVED',
              moderatorId,
              note: `Bulk curated import (${sourceLabel}, batch ${batchId})`,
              scoreDelta,
              reason: `Impor terkurasi disetujui (${sourceLabel}, ${category})`,
            },
            entityRepo,
            moderationAuditRepo
          );
          summary.approved += 1;
        }
      } catch (err) {
        summary.failed += 1;
        summary.errors.push({
          row: i + 1,
          error: err?.code || 'ROW_INVALID',
          message: EntityNormalizer.redactForLogs(err?.message || 'Gagal memproses baris'),
        });
      }
    }

    summary.batchCaseGroupIds = Array.from(seenGroups);

    await moderationAuditRepo.insert({
      action: 'BULK_CURATED_IMPORT',
      actorId: moderatorId || 'admin',
      targetType: 'fraud_report_batch',
      targetId: batchId,
      details: {
        received: summary.received,
        inserted: summary.inserted,
        approved: summary.approved,
        duplicatesSkipped: summary.duplicatesSkipped,
        failed: summary.failed,
      },
    });

    return {
      batchId,
      ...summary,
    };
  }
}

module.exports = ScamDirectoryService;
