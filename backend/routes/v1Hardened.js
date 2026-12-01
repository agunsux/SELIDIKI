// routes/v1Hardened.js
/**
 * SELIDIKI Hardened API v1 Routes
 *
 * Strictly enforces: routes -> services -> repositories -> database
 * Zero direct repository or database imports.
 */

const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();

const {
  verifyFirebaseToken,
  authenticateUserOrApiKey,
  optionalAuth,
  requireRole,
} = require('../middleware/auth');

const EntityCheckService = require('../services/entityCheckService');
const ScamAnalyzerService = require('../services/scamAnalyzerService');
const ReportService = require('../services/reportService');
const DisputeService = require('../services/disputeService');
const MerchantService = require('../services/merchantService');
const ApiKeyService = require('../services/apiKeyService');
const OpsMetricsService = require('../services/opsMetricsService');
const OpenApiService = require('../services/openApiService');
const { ValidationError } = require('../utils/errors');

// ── Endpoint Rate Limiters (return clean 429 JSON) ───────────────────
function createLimiter(envMaxKey, defaultMax, windowMs, message) {
  return rateLimit({
    windowMs,
    max: () => parseInt(process.env[envMaxKey] || String(defaultMax), 10),
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).json({
        error: 'RATE_LIMITED',
        message,
        statusCode: 429,
      });
    },
  });
}

const entityCheckLimiter = createLimiter(
  'ENTITY_CHECK_RATE_LIMIT_MAX',
  120,
  60 * 1000,
  'Terlalu banyak permintaan pengecekan entitas. Coba lagi dalam 1 menit.'
);

const scamAnalyzeLimiter = createLimiter(
  'SCAM_ANALYZE_RATE_LIMIT_MAX',
  60,
  60 * 1000,
  'Terlalu banyak permintaan analisis teks. Coba lagi dalam 1 menit.'
);

const reportsLimiter = createLimiter(
  'REPORTS_RATE_LIMIT_MAX',
  30,
  60 * 1000,
  'Terlalu banyak pengiriman laporan. Coba lagi dalam 1 menit.'
);

const publicDisputeLimiter = createLimiter(
  'DISPUTE_RATE_LIMIT_MAX',
  20,
  15 * 60 * 1000,
  'Terlalu banyak pengajuan sanggahan. Coba lagi dalam 15 menit.'
);

const publicMerchantLimiter = createLimiter(
  'MERCHANT_RATE_LIMIT_MAX',
  100,
  60 * 1000,
  'Terlalu banyak permintaan profil merchant. Coba lagi dalam 1 menit.'
);

const publicDocsLimiter = createLimiter(
  'DOCS_RATE_LIMIT_MAX',
  120,
  60 * 1000,
  'Terlalu banyak permintaan dokumentasi OpenAPI. Coba lagi dalam 1 menit.'
);

router.get('/openapi.json', publicDocsLimiter, (req, res, next) => {
  try {
    const spec = OpenApiService.getSpec();
    res.set('Cache-Control', 'public, max-age=300').status(200).json(spec);
  } catch (err) {
    next(err);
  }
});

const REPORT_ID_REGEX = /^(\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const adminAuth = [verifyFirebaseToken, requireRole(['admin'])];

router.get('/admin/reports', ...adminAuth, async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store').json({ reports: await ReportService.listForModeration(req.query) });
  } catch (err) {
    next(err);
  }
});

router.get('/admin/disputes', ...adminAuth, async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store').json({ disputes: await DisputeService.listForModeration(req.query) });
  } catch (err) {
    next(err);
  }
});

router.post('/admin/merchants', ...adminAuth, async (req, res, next) => {
  try {
    const { created, merchant } = await MerchantService.upsertPilotMerchant(req.body || {});
    res.status(created ? 201 : 200).json({ merchant });
  } catch (err) {
    next(err);
  }
});

router.post('/admin/api-keys', ...adminAuth, async (req, res, next) => {
  try {
    const body = req.body || {};
    const createdBy = req.user?.uid || req.user?.sub || 'admin';
    const created = await ApiKeyService.createApiKey({
      clientName: body.clientName,
      contactEmail: body.contactEmail,
      plan: body.plan,
      monthlyQuota: body.monthlyQuota,
      createdBy,
    });
    res.set('Cache-Control', 'no-store').status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.get('/admin/api-keys', ...adminAuth, async (req, res, next) => {
  try {
    const apiKeys = await ApiKeyService.listApiKeys();
    res.set('Cache-Control', 'no-store').status(200).json({ apiKeys });
  } catch (err) {
    next(err);
  }
});

router.patch('/admin/api-keys/:id', ...adminAuth, async (req, res, next) => {
  try {
    const body = req.body || {};
    const moderatorId = req.user?.uid || req.user?.sub || 'admin';
    const record = await ApiKeyService.updateApiKey(req.params.id, {
      status: body.status,
      monthlyQuota: body.monthlyQuota,
      moderatorId,
    });
    res.set('Cache-Control', 'no-store').status(200).json({ record });
  } catch (err) {
    next(err);
  }
});

router.get('/admin/metrics', ...adminAuth, async (req, res, next) => {
  try {
    const metrics = await OpsMetricsService.getOpsMetrics();
    res.set('Cache-Control', 'no-store').status(200).json(metrics);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/entity/check
 * Auth: User JWT / Pilot API Key
 * Returns the exact mandatory SELIDIKI v1 explainable risk payload.
 */
router.post('/entity/check', entityCheckLimiter, authenticateUserOrApiKey, async (req, res, next) => {
  try {
    const body = req.body || {};
    const type = body.type || body.entityType;
    const value = body.value ?? body.phone ?? body.accountNumber ?? body.account;
    const bankCode = body.bankCode || body.bank || null;
    const queryId = req.headers['x-request-id'] || undefined;
    const actorId = req.user?.uid || req.user?.phoneHash || null;

    const result = await EntityCheckService.checkEntity({
      type,
      value,
      bankCode,
      actorId,
      queryId,
    });

    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/v1/scam/analyze
 * Auth: User JWT / Pilot API Key
 * Analyzes Indonesian chat/OCR text, extracts embedded phone/bank numbers, returns itemized breakdown.
 */
router.post('/scam/analyze', scamAnalyzeLimiter, authenticateUserOrApiKey, async (req, res, next) => {
  try {
    const body = req.body || {};
    const result = await ScamAnalyzerService.analyzeText({
      text: body.text,
      message: body.message,
      source: body.source || 'chat',
      queryId: req.headers['x-request-id'] || undefined,
    });

    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/v1/reports
 * Auth: User JWT
 * Submits fraud report -> creates PENDING record with reporter deduplication (409 on duplicate).
 */
router.post('/reports', reportsLimiter, verifyFirebaseToken, async (req, res, next) => {
  try {
    const body = req.body || {};
    const reporterId = req.user?.uid || req.user?.phoneHash || req.user?.sub;
    const result = await ReportService.submitReport({
      entityType: body.entityType || body.type,
      value: body.value ?? body.target,
      bankCode: body.bankCode || body.bank_code || null,
      category: body.category,
      description: body.description ?? null,
      evidenceRef: body.evidenceRef || body.evidence_url || null,
      evidenceMetadata: body.evidenceMetadata || body.evidence || null,
      province: body.province || null,
      reporterId,
    });

    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/v1/disputes
 * Auth: Public (rate-limited) / User JWT
 * Submits dispute/correction request for an entity (status = OPEN).
 */
router.post('/disputes', publicDisputeLimiter, optionalAuth, async (req, res, next) => {
  try {
    const body = req.body || {};
    const result = await DisputeService.submitDispute({
      entityType: body.entityType || body.type,
      value: body.value,
      bankCode: body.bankCode || body.bank_code || null,
      claimantContact: body.claimantContact || body.contact,
      reason: body.reason,
      evidenceRef: body.evidenceRef || body.evidence_ref || null,
    });

    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/v1/merchants/:slug
 * Auth: Public (rate-limited)
 * Returns verified merchant Trust-Badge profile (official phone/bank masked + clean status).
 */
router.get('/merchants/:slug', publicMerchantLimiter, async (req, res, next) => {
  try {
    const result = await MerchantService.getMerchantBySlug(req.params.slug);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * PATCH /api/v1/admin/reports/:id
 * Auth: Admin Role JWT
 * Approve/reject report; APPROVED triggers atomic risk accumulation + audit trail.
 */
router.patch(
  '/admin/reports/:id',
  verifyFirebaseToken,
  requireRole(['admin']),
  async (req, res, next) => {
    try {
      const rawId = String(req.params.id || '').trim();
      if (!REPORT_ID_REGEX.test(rawId)) {
        throw new ValidationError('Format ID laporan tidak valid', 'INVALID_REPORT_ID');
      }
      const reportId = /^\d+$/.test(rawId) ? parseInt(rawId, 10) : rawId;
      const body = req.body || {};
      const moderatorId = req.user?.uid || req.user?.phoneHash || 'admin';

      const result = await ReportService.moderateReport(reportId, {
        status: body.status,
        moderatorId,
        note: body.note || body.reason || '',
        scoreDelta: body.scoreDelta !== undefined ? body.scoreDelta : ReportService.DEFAULT_APPROVAL_DELTA,
        reason: body.reason || null,
      });

      return res.status(200).json({
        report: result.report,
        scoreUpdate: result.scoreUpdate
          ? {
              entityId: result.scoreUpdate.entity.id,
              previousScore: result.scoreUpdate.previousScore,
              delta: result.scoreUpdate.delta,
              newScore: result.scoreUpdate.newScore,
              historyId: result.scoreUpdate.historyEntry.id,
            }
          : null,
        auditId: result.auditEntry.id,
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * PATCH /api/v1/admin/disputes/:id
 * Auth: Admin Role JWT
 * Resolve or review a dispute; RESOLVED_CLEARED triggers atomic negative score adjustment/reset.
 */
router.patch(
  '/admin/disputes/:id',
  verifyFirebaseToken,
  requireRole(['admin']),
  async (req, res, next) => {
    try {
      const disputeId = String(req.params.id || '').trim();
      if (!disputeId) {
        throw new ValidationError('ID sanggahan tidak valid', 'INVALID_DISPUTE_ID');
      }
      const body = req.body || {};
      const moderatorId = req.user?.uid || req.user?.phoneHash || 'admin';

      const result = await DisputeService.resolveDispute(disputeId, {
        status: body.status,
        adminNote: body.adminNote || body.note || '',
        moderatorId,
        adjustmentDelta: body.adjustmentDelta !== undefined ? Number(body.adjustmentDelta) : null,
      });

      return res.status(200).json({
        dispute: result.dispute,
        scoreUpdate: result.scoreUpdate
          ? {
              entityId: result.scoreUpdate.entity.id,
              previousScore: result.scoreUpdate.previousScore,
              delta: result.scoreUpdate.delta,
              newScore: result.scoreUpdate.newScore,
              historyId: result.scoreUpdate.historyEntry.id,
            }
          : null,
        auditId: result.auditEntry.id,
      });
    } catch (err) {
      return next(err);
    }
  }
);

module.exports = router;
