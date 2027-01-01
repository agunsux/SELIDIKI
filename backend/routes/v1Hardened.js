// routes/v1Hardened.js
/**
 * SELIDIKI Hardened API v1 Routes
 *
 * Strictly enforces: routes -> services -> repositories -> database
 * Zero direct repository or database imports.
 */

const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();

const {
  requireReporter,
  authenticateUserOrApiKey,
  optionalAuth,
  requireAdmin,
} = require('../middleware/auth');

const EntityCheckService = require('../services/entityCheckService');
const ScamAnalyzerService = require('../services/scamAnalyzerService');
const ReportService = require('../services/reportService');
const DisputeService = require('../services/disputeService');
const MerchantService = require('../services/merchantService');
const { getSupportConfig } = require('../utils/supportConfig');
const ApiKeyService = require('../services/apiKeyService');
const OpsMetricsService = require('../services/opsMetricsService');
const OpenApiService = require('../services/openApiService');
const QuotaGuardService = require('../services/quotaGuardService');
const SeedSyncService = require('../services/seedSyncService');
const WaitlistService = require('../services/waitlistService');
const RadarService = require('../services/radarService');
const PublicStatsService = require('../services/publicStatsService');
const UniversalSearchService = require('../services/universalSearchService');
const OjkDirectoryService = require('../services/ojkDirectoryService');
const VerifiedEntityService = require('../services/verifiedEntityService');
const MobileBootstrapService = require('../services/mobileBootstrapService');
const SocialSignalService = require('../services/socialSignalService');
const MonthlyMaintenanceService = require('../services/monthlyMaintenanceService');
const PreTransferCheckService = require('../services/preTransferCheckService');
const VerifiedSellerService = require('../services/verifiedSellerService');
const ScamDirectoryService = require('../services/scamDirectoryService');
const { isInternalSsrPublicRead } = require('../middleware/internalApiAuth');
const { ValidationError } = require('../utils/errors');

function timingSafeCompare(candidate, expected) {
  if (typeof candidate !== 'string' || typeof expected !== 'string') return false;
  const a = Buffer.from(candidate, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// ── Endpoint Rate Limiters (return clean 429 JSON) ───────────────────
function createLimiter(envMaxKey, defaultMax, windowMs, message, { skipInternalSsr = false } = {}) {
  return rateLimit({
    windowMs,
    max: () => parseInt(process.env[envMaxKey] || String(defaultMax), 10),
    standardHeaders: true,
    legacyHeaders: false,
    ...(skipInternalSsr ? { skip: (req) => isInternalSsrPublicRead(req) } : {}),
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

const publicRadarLimiter = createLimiter(
  'RADAR_RATE_LIMIT_MAX',
  120,
  60 * 1000,
  'Terlalu banyak permintaan Radar Modus. Coba lagi dalam 1 menit.'
);

const publicStatsLimiter = createLimiter(
  'PUBLIC_STATS_RATE_LIMIT_MAX',
  180,
  60 * 1000,
  'Terlalu banyak permintaan statistik publik. Coba lagi dalam 1 menit.',
  { skipInternalSsr: true }
);

const universalSearchLimiter = createLimiter(
  'UNIVERSAL_SEARCH_RATE_LIMIT_MAX',
  120,
  60 * 1000,
  'Terlalu banyak permintaan pencarian. Coba lagi dalam 1 menit.'
);

const publicWaitlistLimiter = createLimiter(
  'WAITLIST_RATE_LIMIT_MAX',
  20,
  15 * 60 * 1000,
  'Terlalu banyak pendaftaran daftar tunggu. Coba lagi dalam 15 menit.'
);

const internalSyncLimiter = createLimiter(
  'INTERNAL_SYNC_RATE_LIMIT_MAX',
  30,
  60 * 1000,
  'Terlalu banyak permintaan sinkronisasi internal.'
);

const preTransferLimiter = createLimiter(
  'PRE_TRANSFER_RATE_LIMIT_MAX',
  60,
  60 * 1000,
  'Terlalu banyak permintaan cek pra-transfer. Coba lagi dalam 1 menit.'
);

const sellerApplyLimiter = createLimiter(
  'SELLER_APPLY_RATE_LIMIT_MAX',
  10,
  60 * 60 * 1000,
  'Terlalu banyak pengajuan Verified Seller. Coba lagi dalam 1 jam.'
);

const sellerPublicLimiter = createLimiter(
  'SELLER_PUBLIC_RATE_LIMIT_MAX',
  120,
  60 * 1000,
  'Terlalu banyak permintaan profil penjual. Coba lagi dalam 1 menit.',
  { skipInternalSsr: true }
);

const publicDailyQuotaGuard = QuotaGuardService.middleware('public_api');

router.get('/openapi.json', publicDocsLimiter, (req, res, next) => {
  try {
    const spec = OpenApiService.getSpec();
    res.set('Cache-Control', 'public, max-age=300').status(200).json(spec);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/stats/public
 * Auth: Public (rate-limited, 60s in-memory + CDN cache)
 * Returns 100% real aggregate SQLite counts for homepage live infographics (zero PII).
 */
router.get('/stats/public', publicStatsLimiter, async (req, res, next) => {
  try {
    const stats = await PublicStatsService.getPublicStats();
    res
      .set('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300')
      .status(200)
      .json(stats);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/public/ojk-entities
 * Auth: Public (rate-limited, cached)
 * Returns curated official OJK Satgas PASTI illegal entity directory for /pinjol-ilegal.
 */
function cachedPublic(seconds, handler) {
  return async (req, res, next) => {
    try {
      const payload = await handler(req.query);
      return res.set('Cache-Control', `public, max-age=${seconds}, s-maxage=${seconds}`).json(payload);
    } catch (error) { return next(error); }
  };
}

router.get('/public/verified-entities', publicStatsLimiter, cachedPublic(300, (query) => VerifiedEntityService.list(query)));
router.get('/public/banks', publicStatsLimiter, cachedPublic(3600, (query) => VerifiedEntityService.list({ ...query, category: 'bank_id' })));
router.get('/public/config', publicStatsLimiter, (_req, res) => res.set('Cache-Control', 'no-store').json({ support: getSupportConfig() }));
router.get('/mobile/bootstrap-meta', publicStatsLimiter, cachedPublic(300, () => MobileBootstrapService.read()));

/**
 * GET /api/v1/public/scam-directory
 * Auth: Public (rate-limited, cached 60s)
 * Curated public scam directory — UU PDP masked display only, zero raw PII, zero pending reports.
 */
router.get('/public/scam-directory', publicStatsLimiter, async (req, res, next) => {
  try {
    const result = await ScamDirectoryService.listPublicDirectory({
      type: req.query.type,
      category: req.query.category,
      q: req.query.q,
      limit: req.query.limit,
      offset: req.query.offset,
    });
    return res
      .set('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300')
      .status(200)
      .json(result);
  } catch (err) {
    return next(err);
  }
});

router.get('/public/ojk-entities', publicStatsLimiter, (req, res, next) => {
  try {
    const result = OjkDirectoryService.listEntities({
      category: req.query.category,
      q: req.query.q,
      limit: req.query.limit,
      offset: req.query.offset,
    });
    res
      .set('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600')
      .status(200)
      .json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/public/ojk-entities/:slug
 * Auth: Public (rate-limited, cached)
 */
router.get('/public/ojk-entities/:slug', publicStatsLimiter, (req, res, next) => {
  try {
    const result = OjkDirectoryService.getEntityBySlug(req.params.slug);
    if (!result) {
      return res.set('Cache-Control', 'private, no-store').status(404).json({
        error: 'OJK_ENTITY_NOT_FOUND',
        message: 'Entitas OJK Satgas PASTI tidak ditemukan.',
        statusCode: 404,
      });
    }
    return res
      .set('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600')
      .status(200)
      .json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/v1/search/universal
 * Auth: User JWT / Pilot API Key + Daily Quota Guard
 * Single-box universal search across URL/domain, OJK Satgas PASTI entities, phone, bank account, and chat text.
 */
router.post(
  '/search/universal',
  universalSearchLimiter,
  authenticateUserOrApiKey,
  publicDailyQuotaGuard,
  async (req, res, next) => {
    try {
      const body = req.body || {};
      const query = body.query ?? body.q ?? body.text ?? body.value;
      const queryId = req.headers['x-request-id'] || undefined;
      const actorId = req.user?.uid || req.user?.phoneHash || null;

      const result = await UniversalSearchService.search({
        query,
        actorId,
        queryId,
        liveOptIn: body.live_url_verification === true,
      });

      return res.set('Cache-Control', 'no-store').status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * GET /api/v1/radar
 * Auth: Public (rate-limited, cached)
 * Returns strictly anonymous aggregate modus trends and telemetry (zero PII).
 */
router.get('/radar', publicRadarLimiter, async (req, res, next) => {
  try {
    const summary = await RadarService.getRadarSummary();
    res.set('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300').status(200).json(summary);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/waitlist
 * Auth: Public (rate-limited + daily quota guard)
 * Registers hashed email into Public Beta waitlist (no payment gateway, zero plaintext email).
 */
router.post('/waitlist', publicWaitlistLimiter, publicDailyQuotaGuard, async (req, res, next) => {
  try {
    const body = req.body || {};
    const result = await WaitlistService.register({
      email: body.email,
      planInterest: body.planInterest || body.plan,
      note: body.note || null,
      deviceCount: body.deviceCount ?? body.device_count ?? null,
    });
    res.set('Cache-Control', 'no-store').status(result.created ? 201 : 200).json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/check/pre-transfer
 * Auth: Public (rate-limited + daily quota guard)
 * Unified Indonesian pre-transfer shield: bank account + optional phone + sellerName + contextNote.
 */
router.post('/check/pre-transfer', preTransferLimiter, optionalAuth, publicDailyQuotaGuard, async (req, res, next) => {
  try {
    const body = req.body || {};
    const result = await PreTransferCheckService.check({
      bankCode: body.bankCode || body.bank_code || body.bank,
      accountNumber: body.accountNumber ?? body.account_number ?? body.account,
      phoneNumber: body.phoneNumber ?? body.phone_number ?? body.phone ?? null,
      sellerName: body.sellerName ?? body.seller_name ?? null,
      contextNote: body.contextNote ?? body.context_note ?? body.note ?? null,
      actorId: req.user?.uid || req.user?.phoneHash || null,
      queryId: req.headers['x-request-id'] || undefined,
    });
    return res.set('Cache-Control', 'no-store').status(200).json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/v1/public/sellers/:slug
 * Auth: Public (rate-limited, cached 120s)
 * Returns only verified sellers with 100% masked contact/account fields.
 */
router.get('/public/sellers/:slug', sellerPublicLimiter, async (req, res, next) => {
  try {
    const seller = await VerifiedSellerService.getPublicBySlug(req.params.slug);
    return res
      .set('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=300')
      .status(200)
      .json(seller);
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/v1/public/sellers/apply
 * Auth: Public (rate-limited)
 * Free pilot Verified Seller application — stores as pending, zero raw PII logged.
 */
router.post('/public/sellers/apply', sellerApplyLimiter, publicDailyQuotaGuard, async (req, res, next) => {
  try {
    const result = await VerifiedSellerService.apply(req.body || {});
    return res.set('Cache-Control', 'no-store').status(201).json(result);
  } catch (err) {
    return next(err);
  }
});

function verifyInternalApiKey(req, res) {
  const expectedKey = String(process.env.SELIDIKI_INTERNAL_API_KEY || '').trim();
  if (!expectedKey) {
    res.set('Cache-Control', 'no-store').status(503).json({
      error: 'INTERNAL_SYNC_DISABLED',
      message: 'SELIDIKI_INTERNAL_API_KEY belum dikonfigurasi.',
      statusCode: 503,
    });
    return false;
  }

  const providedKey = String(req.headers['x-internal-api-key'] || req.headers['x-api-key'] || '').trim();
  if (!timingSafeCompare(providedKey, expectedKey)) {
    res.set('Cache-Control', 'no-store').status(401).json({
      error: 'INVALID_INTERNAL_API_KEY',
      message: 'Kunci API internal tidak valid.',
      statusCode: 401,
    });
    return false;
  }
  return true;
}

/**
 * POST /api/v1/internal/seed-sync
 * Auth: x-api-key / x-internal-api-key matched timing-safely against SELIDIKI_INTERNAL_API_KEY
 * Receives curated public sync batches (e.g., from GitHub Actions) with dedup,
 * source: 'auto_extracted', status: 'PENDING', and low initial confidence.
 */
router.post('/internal/seed-sync', internalSyncLimiter, async (req, res, next) => {
  try {
    if (!verifyInternalApiKey(req, res)) return;
    const result = await SeedSyncService.syncBatch(req.body || {});
    return res.set('Cache-Control', 'no-store').status(200).json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/v1/internal/social-signals/ingest
 * Auth: x-internal-api-key matched timing-safely against SELIDIKI_INTERNAL_API_KEY
 * Stages hashed social signals and promotes only entities reported by >= 3 distinct accounts.
 */
router.post('/internal/social-signals/ingest', internalSyncLimiter, async (req, res, next) => {
  try {
    if (!verifyInternalApiKey(req, res)) return;
    const body = req.body || {};
    const result = await SocialSignalService.ingestSignals({
      signals: body.signals,
      provider: body.provider || 'twitterapi_io',
      tweetsScanned: body.tweets_scanned ?? body.tweetsScanned ?? 0,
      dryRun: body.dry_run === true || body.dryRun === true,
    });
    return res.set('Cache-Control', 'no-store').status(200).json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/v1/internal/maintenance/monthly
 * Auth: x-internal-api-key matched timing-safely against SELIDIKI_INTERNAL_API_KEY
 * Runs legal feed sync + >180d phone recency decay + >120d staging cleanup + monthly audit log.
 */
router.post('/internal/maintenance/monthly', internalSyncLimiter, async (req, res, next) => {
  try {
    if (!verifyInternalApiKey(req, res)) return;
    const body = req.body || {};
    const result = await MonthlyMaintenanceService.runMonthlyMaintenance({
      dryRun: body.dry_run === true || body.dryRun === true,
      syncFeeds: body.sync_feeds !== false && body.syncFeeds !== false,
      provider: body.provider || 'none',
      tweetsScanned: body.tweets_scanned ?? body.tweetsScanned ?? 0,
      signalsStaged: body.signals_staged ?? body.signalsStaged ?? 0,
      entitiesPromoted: body.entities_promoted ?? body.entitiesPromoted ?? 0,
      sources: Array.isArray(body.sources) ? body.sources : undefined,
      notes: body.notes || null,
    });
    return res.set('Cache-Control', 'no-store').status(200).json(result);
  } catch (err) {
    return next(err);
  }
});

const REPORT_ID_REGEX = /^(\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const adminAuth = [requireAdmin];

router.get('/admin/merchants', ...adminAuth, async (req, res, next) => {
  try {
    return res.set('Cache-Control', 'no-store').json({ items: await MerchantService.listApplications(req.query) });
  } catch (error) { return next(error); }
});

router.patch('/admin/merchants/:id/status', ...adminAuth, async (req, res, next) => {
  try {
    return res.set('Cache-Control', 'no-store').json(await MerchantService.moderate(req.params.id, req.body || {}));
  } catch (error) { return next(error); }
});

router.get('/admin/sellers', ...adminAuth, async (req, res, next) => {
  try {
    const items = await VerifiedSellerService.listForAdmin({
      status: req.query.status || null,
      limit: req.query.limit,
    });
    return res.set('Cache-Control', 'no-store').status(200).json({ items });
  } catch (err) {
    return next(err);
  }
});

router.patch('/admin/sellers/:id/status', ...adminAuth, async (req, res, next) => {
  try {
    const body = req.body || {};
    const moderatorId = req.user?.uid || req.user?.phoneHash || 'admin';
    const seller = await VerifiedSellerService.moderateStatus(req.params.id, {
      status: body.status,
      note: body.note || body.reason || '',
      moderatorId,
      notesPublic: body.notesPublic ?? body.notes_public,
    });
    return res.set('Cache-Control', 'no-store').status(200).json({ seller });
  } catch (err) {
    return next(err);
  }
});

router.get('/admin/reports', ...adminAuth, async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store').json({ reports: await ReportService.listForModeration(req.query) });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/admin/reports/bulk-import
 * Auth: Admin Role JWT / Admin session
 * Curated batch import (JSON array) -> normalize, HMAC-SHA256 hash, mask, deduplicate, audit log.
 */
router.post('/admin/reports/bulk-import', ...adminAuth, async (req, res, next) => {
  try {
    const body = req.body || {};
    const items = Array.isArray(body) ? body : body.items;
    const moderatorId = req.user?.uid || req.user?.phoneHash || 'admin';
    const result = await ScamDirectoryService.bulkImport(items, {
      moderatorId,
      defaultAutoApprove: body.autoApprove === true,
    });
    return res.set('Cache-Control', 'no-store').status(200).json(result);
  } catch (err) {
    return next(err);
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
router.post('/entity/check', entityCheckLimiter, authenticateUserOrApiKey, publicDailyQuotaGuard, async (req, res, next) => {
  try {
    const body = req.body || {};
    const type = body.type || body.entityType;
    const value = body.value ?? body.phone ?? body.accountNumber ?? body.account;
    const bankCode = body.bankCode || body.bank || null;
    const queryId = req.headers['x-request-id'] || undefined;
    const actorId = req.user?.uid || req.user?.phoneHash || null;

    const upperType = String(type || '').trim().toUpperCase();
    if (['URL_DOMAIN', 'URL', 'DOMAIN', 'ILLEGAL_ENTITY', 'ENTITY_NAME'].includes(upperType)) {
      const result = await UniversalSearchService.search({
        query: value,
        actorId,
        queryId,
      });
      return res.status(200).json(result);
    }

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
router.post('/scam/analyze', scamAnalyzeLimiter, authenticateUserOrApiKey, publicDailyQuotaGuard, async (req, res, next) => {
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
router.post('/reports', reportsLimiter, requireReporter, publicDailyQuotaGuard, async (req, res, next) => {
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
      linkedEntities: Array.isArray(body.linkedEntities) ? body.linkedEntities : null,
      reporterId,
      reporterSession: req.reporterSession,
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
router.post('/disputes', publicDisputeLimiter, optionalAuth, publicDailyQuotaGuard, async (req, res, next) => {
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
const merchantApplyLimiter = createLimiter('MERCHANT_APPLY_RATE_MAX', 5, 60 * 60 * 1000, 'Terlalu banyak pengajuan. Coba lagi dalam satu jam.');
router.post('/merchants/apply', merchantApplyLimiter, async (req, res, next) => {
  try {
    return res.set('Cache-Control', 'no-store').status(201).json(await MerchantService.apply(req.body || {}));
  } catch (error) { return next(error); }
});

router.get(['/merchants/:slug', '/public/merchants/:slug'], publicMerchantLimiter, async (req, res, next) => {
  try {
    const result = await MerchantService.getMerchantBySlug(req.params.slug, { legacy: req.path.startsWith('/merchants/') });
    return res.set('Cache-Control', 'no-store').status(200).json(result);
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
  ...adminAuth,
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
  ...adminAuth,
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
