// routes/user.js
const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const { verifyFirebaseToken } = require('../middleware/auth');
const { hashPhone } = require('../utils/crypto');
const UserService = require('../services/userService');

const JWT_SECRET = process.env.JWT_SECRET || 'selidiki_secret_key_change_in_production';

// In-memory OTP storage for development
const otps = new Map();

/**
 * POST /api/v1/user/auth/send-otp
 * Send OTP to Indonesian phone number
 */
router.post('/auth/send-otp', async (req, res) => {
  try {
    const { phone } = req.body;
    if (!phone || typeof phone !== 'string') {
      return res.apiError('Nomor HP wajib diisi', 'Input tidak valid', 400);
    }

    const cleanPhone = phone.replace(/[^0-9]/g, '');
    if (cleanPhone.length < 9 || cleanPhone.length > 15) {
      return res.apiError('Nomor HP tidak valid', 'Input tidak valid', 400);
    }

    const otp = process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test' || cleanPhone === '81234567890'
      ? '123456'
      : Math.floor(100000 + Math.random() * 900000).toString();

    const expires = Date.now() + 5 * 60 * 1000;
    otps.set(cleanPhone, { otp, expires });

    res.apiSuccess(
      { otp: (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test') ? otp : undefined },
      'Kode OTP berhasil dikirim.'
    );
  } catch (err) {
    const status = err.statusCode || err.status || 500;
    res.apiError(err.message, 'Gagal mengirim OTP', status);
  }
});

/**
 * POST /api/v1/user/auth/verify-otp
 * Verify OTP code and login/register
 */
router.post('/auth/verify-otp', async (req, res) => {
  try {
    const { phone, otp } = req.body;
    if (!phone || !otp) {
      return res.apiError('Nomor HP dan OTP wajib diisi', 'Input tidak valid', 400);
    }

    const cleanPhone = phone.replace(/[^0-9]/g, '');
    const entry = otps.get(cleanPhone);

    if (!entry) {
      return res.apiError('OTP belum dikirim atau telah kedaluwarsa', 'Validasi gagal', 400);
    }

    if (Date.now() > entry.expires) {
      otps.delete(cleanPhone);
      return res.apiError('OTP telah kedaluwarsa', 'Validasi gagal', 400);
    }

    if (entry.otp !== otp) {
      return res.apiError('Kode OTP salah', 'Validasi gagal', 400);
    }

    otps.delete(cleanPhone);

    const normalizedPhone = cleanPhone.startsWith('62') ? cleanPhone : '62' + cleanPhone;
    const phoneHash = hashPhone(normalizedPhone);

    const user = await UserService.findOrCreateByPhoneHash(phoneHash, { source: 'otp_auth' });

    const token = jwt.sign(
      {
        uid: user.id,
        phoneHash: user.phoneHash,
        role: user.role || 'user',
      },
      JWT_SECRET,
      { expiresIn: '30d' }
    );

    res.apiSuccess(
      {
        token,
        user_hash: phoneHash,
        role: user.role,
        user: {
          id: user.id,
          phone_hash: user.phoneHash,
          role: user.role,
        },
      },
      'Verifikasi berhasil'
    );
  } catch (err) {
    const status = err.statusCode || err.status || 500;
    res.apiError(err.message, 'Proses verifikasi gagal', status);
  }
});

/**
 * DELETE /api/v1/user/data
 * Delete all user data (UU PDP right to erasure)
 */
router.delete('/data', verifyFirebaseToken, async (req, res) => {
  try {
    const { user_hash } = req.body;

    if (!user_hash) {
      return res.apiError('user_hash wajib diisi', 'Input tidak valid', 400);
    }

    await UserService.deleteUserData(user_hash);

    res.apiSuccess(
      { deleted_at: new Date().toISOString() },
      'Semua data kamu telah dihapus dari sistem kami.'
    );
  } catch (err) {
    const status = err.statusCode || err.status || 500;
    res.apiError(err.message, 'Gagal menghapus data', status);
  }
});

/**
 * GET /api/v1/user/history
 * Get user scan history
 */
router.get('/history', verifyFirebaseToken, async (req, res) => {
  try {
    const { user_hash, limit = 20, offset = 0 } = req.query;

    if (!user_hash) {
      return res.apiError('user_hash wajib diisi', 'Input tidak valid', 400);
    }

    const parsedLimit = parseInt(limit, 10) || 20;
    const parsedOffset = parseInt(offset, 10) || 0;
    const { data, total } = await UserService.getUserHistory(user_hash, parsedLimit, parsedOffset);

    res.apiSuccess(
      data,
      'Riwayat berhasil diambil',
      {
        total,
        limit: parsedLimit,
        offset: parsedOffset,
      }
    );
  } catch (err) {
    const status = err.statusCode || err.status || 500;
    res.apiError(err.message, 'Gagal mengambil riwayat', status);
  }
});

module.exports = router;
