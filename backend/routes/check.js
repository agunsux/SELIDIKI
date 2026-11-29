// routes/check.js
const express = require('express');
const router = express.Router();
const LegacyCheckService = require('../services/legacyCheckService');

/**
 * GET /api/v1/check/phone/:number
 * Get phone reputation score
 */
router.get('/phone/:number', async (req, res) => {
  try {
    const result = await LegacyCheckService.checkPhone(req.params.number);
    res.apiSuccess(result, 'Pengecekan nomor HP berhasil');
  } catch (err) {
    const status = err.statusCode || err.status || 500;
    res.apiError(err.message, status === 400 ? 'Validasi gagal' : 'Gagal memeriksa nomor HP', status);
  }
});

/**
 * GET /api/v1/check/account
 * Get bank account risk score
 * Query: ?bank=BCA&account=1234567890
 */
router.get('/account', async (req, res) => {
  try {
    const { bank, account } = req.query;
    const result = await LegacyCheckService.checkAccount(bank, account);
    res.apiSuccess(result, 'Pengecekan rekening berhasil');
  } catch (err) {
    const status = err.statusCode || err.status || 500;
    res.apiError(err.message, status === 400 ? 'Validasi gagal' : 'Gagal memeriksa rekening', status);
  }
});

module.exports = router;
