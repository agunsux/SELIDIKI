'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const AuthService = require('../services/authService');
const { requireAdmin } = require('../middleware/auth');
const { ForbiddenError, ValidationError } = require('../utils/errors');
const {
  SESSION_TTL_SECONDS,
  extractSessionToken,
  shouldUseSecureCookie,
  buildSessionCookie,
  buildClearSessionCookie,
} = require('../utils/passwordAuth');

const router = express.Router();

function createAuthLimiter(envKey, defaultMax, message) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max: () => Number.parseInt(process.env[envKey] || String(defaultMax), 10),
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: 'RATE_LIMITED',
        message,
        statusCode: 429,
      });
    },
  });
}

const signupLimiter = createAuthLimiter(
  'AUTH_SIGNUP_RATE_LIMIT_MAX',
  20,
  'Terlalu banyak percobaan pendaftaran. Coba lagi dalam 15 menit.'
);

const loginLimiter = createAuthLimiter(
  'AUTH_LOGIN_RATE_LIMIT_MAX',
  30,
  'Terlalu banyak percobaan masuk. Coba lagi dalam 15 menit.'
);

const privateNoStore = (res) => res.set('Cache-Control', 'private, no-store');

const deletionLimiter = createAuthLimiter('AUTH_DELETE_RATE_LIMIT_MAX', 5,
  'Terlalu banyak percobaan penghapusan. Coba lagi dalam 15 menit.');

function deletionHandler(publicRequest) {
  return async (req, res, next) => {
    privateNoStore(res);
    try {
      const origin = req.get('origin');
      if (req.get('sec-fetch-site') === 'cross-site' || (origin &&
        ![`https://${req.get('host')}`, ...(process.env.NODE_ENV === 'production' ? [] : [`http://${req.get('host')}`])].includes(origin))) {
        throw new ForbiddenError('Asal permintaan tidak diizinkan.');
      }
      if (!req.is('application/json')) throw new ValidationError('Gunakan format JSON.', 'INVALID_CONTENT_TYPE');
      const { email, password, confirmed } = req.body || {};
      await AuthService.deleteAccount({ token: extractSessionToken(req)?.token, email, password, confirmed }, { publicRequest });
      res.setHeader('Set-Cookie', buildClearSessionCookie({ secure: shouldUseSecureCookie(req) }));
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  };
}

router.delete('/auth/account', deletionLimiter, deletionHandler(false));
router.post('/auth/delete-account', deletionLimiter, deletionHandler(false));
router.post('/public/account-deletion-request', deletionLimiter, deletionHandler(true));

router.post('/auth/signup', signupLimiter, async (req, res, next) => {
  try {
    const result = await AuthService.signup(req.body || {});
    const secure = shouldUseSecureCookie(req);
    privateNoStore(res);
    res.setHeader('Set-Cookie', buildSessionCookie(result.token, { secure, maxAge: SESSION_TTL_SECONDS }));
    return res.status(201).json({
      authenticated: true,
      role: result.user.role,
      user: result.user,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/login', loginLimiter, async (req, res, next) => {
  try {
    const result = await AuthService.login(req.body || {});
    const secure = shouldUseSecureCookie(req);
    privateNoStore(res);
    res.setHeader('Set-Cookie', buildSessionCookie(result.token, { secure, maxAge: SESSION_TTL_SECONDS }));
    return res.status(200).json({
      authenticated: true,
      role: result.user.role,
      user: result.user,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/logout', async (req, res, next) => {
  try {
    const extracted = extractSessionToken(req);
    if (extracted?.token) {
      await AuthService.logout(extracted.token);
    }
    const secure = shouldUseSecureCookie(req);
    privateNoStore(res);
    res.setHeader('Set-Cookie', buildClearSessionCookie({ secure }));
    return res.status(200).json({ ok: true, authenticated: false });
  } catch (err) {
    return next(err);
  }
});

router.get('/auth/me', async (req, res, next) => {
  try {
    privateNoStore(res);
    const extracted = extractSessionToken(req);
    if (!extracted?.token) {
      return res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'Belum masuk.',
        statusCode: 401,
      });
    }
    const session = await AuthService.authenticateSessionToken(extracted.token);
    if (!session) {
      return res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'Sesi tidak valid atau telah berakhir.',
        statusCode: 401,
      });
    }
    return res.status(200).json({
      authenticated: true,
      role: session.user.role,
      user: session.user,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/change-password', loginLimiter, async (req, res, next) => {
  try {
    privateNoStore(res);
    const extracted = extractSessionToken(req);
    if (!extracted?.token) {
      return res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'Autentikasi diperlukan.',
        statusCode: 401,
      });
    }
    const session = await AuthService.authenticateSessionToken(extracted.token);
    if (!session) {
      return res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'Sesi tidak valid atau telah berakhir.',
        statusCode: 401,
      });
    }
    const result = await AuthService.changePassword(session.user.id, req.body || {}, session.user);
    const secure = shouldUseSecureCookie(req);
    res.setHeader('Set-Cookie', buildSessionCookie(result.token, { secure, maxAge: SESSION_TTL_SECONDS }));
    return res.status(200).json({
      ok: true,
      user: result.user,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/admin/users', requireAdmin, async (req, res, next) => {
  try {
    privateNoStore(res);
    res.set('X-Robots-Tag', 'noindex, nofollow');
    const result = await AuthService.listUsersForAdmin(req.query || {});
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
});

router.patch('/admin/users/:id', requireAdmin, async (req, res, next) => {
  try {
    privateNoStore(res);
    res.set('X-Robots-Tag', 'noindex, nofollow');
    const user = await AuthService.updateUserByAdmin(req.params.id, req.body || {}, req.user || {});
    return res.status(200).json({ user });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
