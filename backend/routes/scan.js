// routes/scan.js
const express = require('express');
const router = express.Router();
const ScanService = require('../services/scanService');

/**
 * POST /api/v1/scan/message
 * Analyze SMS or WhatsApp message for scam
 */
router.post('/message', async (req, res) => {
  try {
    const { message, user_hash } = req.body;

    if (!message || typeof message !== 'string') {
      return res.apiError('Field "message" wajib diisi', 'Validasi gagal', 400);
    }

    if (message.length > 5000) {
      return res.apiError('Pesan terlalu panjang (max 5000 karakter)', 'Validasi gagal', 400);
    }

    const result = await ScanService.scanMessage({ message, userHash: user_hash });
    res.apiSuccess(result, 'Analisis pesan berhasil');
  } catch (err) {
    const status = err.statusCode || err.status || 500;
    res.apiError(err.message, 'Gagal menganalisis pesan', status);
  }
});

/**
 * POST /api/v1/scan/url
 * Analyze URL for phishing
 */
router.post('/url', async (req, res) => {
  try {
    const { url, user_hash } = req.body;

    if (!url || typeof url !== 'string') {
      return res.apiError('Field "url" wajib diisi', 'Validasi gagal', 400);
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(url);
    } catch {
      return res.apiError('Format URL tidak valid', 'Validasi gagal', 400);
    }

    const result = await ScanService.scanUrl({
      url,
      domain: parsedUrl.hostname,
      userHash: user_hash,
    });

    res.apiSuccess(
      {
        ...result,
        domain: parsedUrl.hostname,
      },
      'Analisis URL berhasil',
      { domain: parsedUrl.hostname }
    );
  } catch (err) {
    const status = err.statusCode || err.status || 500;
    res.apiError(err.message, 'Gagal menganalisis URL', status);
  }
});

/**
 * POST /api/v1/scan/screenshot
 * Analyze screenshot for scam content
 */
router.post('/screenshot', async (req, res) => {
  try {
    const { image_base64, user_hash } = req.body;

    if (!image_base64) {
      return res.apiError('Field "image_base64" wajib diisi', 'Validasi gagal', 400);
    }

    if (image_base64.length > 5500000) {
      return res.apiError('Ukuran gambar terlalu besar (max 4MB)', 'Validasi gagal', 400);
    }

    const result = await ScanService.scanScreenshot({
      imageBase64: image_base64,
      userHash: user_hash,
    });

    res.apiSuccess(result, 'Analisis screenshot berhasil');
  } catch (err) {
    const status = err.statusCode || err.status || 500;
    res.apiError(err.message, 'Gagal menganalisis screenshot', status);
  }
});

module.exports = router;
