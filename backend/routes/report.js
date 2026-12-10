// routes/report.js
/**
 * Legacy /api/v1/report compatibility route.
 * Hardened: routes phone/whatsapp/account submissions through ReportService.submitReport
 * (PENDING isolation + EntityNormalizer + 409 deduplication — NEVER mutates risk scores directly).
 * Deprecated target types (e.g., raw link) return HTTP 410 Gone directing to /api/v1/reports or /api/v1/scam/analyze.
 */
const express = require('express');
const router = express.Router();
const multer = require('multer');
const { verifyFirebaseToken, requireReporter } = require('../middleware/auth');
const ReportService = require('../services/reportService');
const StorageService = require('../services/storageService');

const upload = multer({ storage: multer.memoryStorage() });

/**
 * POST /api/v1/report
 * Routes strictly through hardened PENDING moderation workflow (zero direct score mutation).
 */
router.post('/', requireReporter, async (req, res) => {
  try {
    const {
      target_type,
      target,
      category,
      description,
      evidence_url,
      bank_code,
      province,
    } = req.body || {};

    if (!target_type) {
      return res.apiError('target_type wajib diisi', 'Validasi gagal', 400);
    }

    const normalizedTargetType = String(target_type).trim().toLowerCase();
    if (normalizedTargetType === 'link') {
      return res.apiError(
        'Pelaporan tipe "link" pada endpoint legacy telah dinonaktifkan. Gunakan POST /api/v1/scam/analyze atau POST /api/v1/reports.',
        'Endpoint deprecated',
        410
      );
    }

    const entityTypeMap = {
      phone: 'PHONE',
      whatsapp: 'PHONE',
      account: 'BANK_ACCOUNT',
      bank_account: 'BANK_ACCOUNT',
      ewallet: 'BANK_ACCOUNT',
    };

    const mappedEntityType = entityTypeMap[normalizedTargetType];
    if (!mappedEntityType) {
      return res.apiError('target_type tidak valid', 'Validasi gagal', 400);
    }

    const reporterId = req.user?.uid || req.user?.phoneHash || req.user?.sub;
    const submitted = await ReportService.submitReport({
      entityType: mappedEntityType,
      value: target,
      bankCode: bank_code || null,
      category,
      description: description ?? null,
      evidenceRef: evidence_url || null,
      province: province || null,
      reporterId,
      reporterSession: req.reporterSession,
    });

    return res.apiSuccess(
      {
        report_id: submitted.reportId,
        tracking_id: submitted.trackingId,
        entity_id: submitted.entityId,
        status: submitted.status, // Always 'PENDING'
        submitted_at: submitted.submittedAt,
      },
      'Laporan berhasil dikirim untuk moderasi (PENDING). Terima kasih telah melindungi komunitas!'
    );
  } catch (err) {
    const status = err.statusCode || err.status || 500;
    return res.apiError(err.message, 'Gagal mengirim laporan', status);
  }
});

/**
 * GET /api/v1/report/trending
 * Get approved trending fraud reports (public)
 */
router.get('/trending', async (req, res) => {
  try {
    const { limit = 10, category } = req.query;
    const reports = await ReportService.findApprovedTrending({
      limit: Math.min(parseInt(limit, 10) || 10, 50),
      category,
    });

    res.apiSuccess(reports, 'Trending laporan berhasil diambil');
  } catch (err) {
    res.apiError(err.message, 'Gagal mengambil data trending', 500);
  }
});

/**
 * POST /api/v1/report/evidence/upload
 * Upload evidence file (image/pdf)
 */
router.post('/evidence/upload', verifyFirebaseToken, upload.single('evidence'), async (req, res) => {
  try {
    if (!req.file) {
      return res.apiError('File evidence tidak ditemukan', 'Upload gagal', 400);
    }

    const fileUrl = await StorageService.upload(req.file);

    res.apiSuccess(
      {
        evidence_url: fileUrl,
        filename: req.file.originalname,
        uploaded_at: new Date().toISOString(),
      },
      'Evidence berhasil diunggah'
    );
  } catch (err) {
    res.apiError(err.message, 'Gagal mengunggah evidence', 400);
  }
});

module.exports = router;
