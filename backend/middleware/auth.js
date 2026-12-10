// middleware/auth.js
const crypto = require('crypto');
const { getAuth } = require('firebase-admin/auth');
const jwt = require('jsonwebtoken');
const UserService = require('../services/userService');
const ApiKeyService = require('../services/apiKeyService');
const AuthService = require('../services/authService');
const { extractSessionToken } = require('../utils/passwordAuth');

function getJwtSecret() {
  return process.env.JWT_SECRET || 'selidiki_secret_key_change_in_production';
}

function getSupabaseJwtSecret() {
  return process.env.SUPABASE_JWT_SECRET || '';
}

function getConfiguredPilotApiKeys() {
  const keys = [];
  if (process.env.PILOT_API_KEYS) {
    for (const part of process.env.PILOT_API_KEYS.split(',')) {
      const trimmed = part.trim();
      if (trimmed) keys.push(trimmed);
    }
  }
  if (process.env.PILOT_API_KEY && process.env.PILOT_API_KEY.trim()) {
    keys.push(process.env.PILOT_API_KEY.trim());
  }
  return keys;
}

function timingSafeKeyMatch(candidate, configuredKey) {
  const a = Buffer.from(String(candidate));
  const b = Buffer.from(String(configuredKey));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function verifyPilotApiKeyHeader(req) {
  const apiKey = req.headers['x-api-key'];
  if (!apiKey || typeof apiKey !== 'string') return null;

  const configured = getConfiguredPilotApiKeys();
  for (const key of configured) {
    if (timingSafeKeyMatch(apiKey.trim(), key)) {
      const keyFingerprint = crypto.createHash('sha256').update(apiKey.trim()).digest('hex').slice(0, 16);
      return {
        uid: `pilot-key:${keyFingerprint}`,
        role: 'pilot',
        authType: 'api_key',
      };
    }
  }
  return null;
}

/**
 * Verify token and attach user to request.
 * Supports Custom JWT, Supabase JWT, and Firebase ID Token.
 */
async function decodeAndVerifyToken(authHeader) {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }

  const token = authHeader.split('Bearer ')[1];

  // Try Custom JWT first
  try {
    const decoded = jwt.verify(token, getJwtSecret());
    if (decoded) return decoded;
  } catch {
    // Continue
  }

  // Try Supabase JWT
  const supabaseSecret = getSupabaseJwtSecret();
  if (supabaseSecret) {
    try {
      const decoded = jwt.verify(token, supabaseSecret);
      if (decoded) {
        return {
          uid: decoded.sub,
          phoneHash: decoded.phone_hash || decoded.email_hash || '',
          role: decoded.role || 'user',
          isSupabase: true,
        };
      }
    } catch {
      // Continue
    }
  }

  // Try Firebase
  try {
    const decodedToken = await getAuth().verifyIdToken(token);
    return decodedToken;
  } catch {
    // Continue
  }

  return null;
}

async function hydrateUserRole(decoded) {
  try {
    const dbUser = decoded.phoneHash
      ? await UserService.findByHash(decoded.phoneHash)
      : decoded.uid
      ? await UserService.findByFirebaseUid(decoded.uid)
      : null;

    if (dbUser) {
      decoded.role = dbUser.role || dbUser.metadata?.role || decoded.role || 'user';
      decoded.dbId = dbUser.id;
    } else {
      decoded.role = decoded.role || 'user';
    }
  } catch {
    decoded.role = decoded.role || 'user';
  }
  return decoded;
}

/**
 * Strict User JWT verification middleware (Firebase, Supabase, or Custom JWT).
 */
async function verifyFirebaseToken(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.apiError('Token autentikasi diperlukan', 'Autentikasi gagal', 401);
  }

  try {
    const decoded = await decodeAndVerifyToken(authHeader);
    if (!decoded) {
      return res.apiError('Token tidak valid', 'Autentikasi gagal', 401);
    }

    req.user = await hydrateUserRole(decoded);
    next();
  } catch {
    return res.apiError('Proses autentikasi gagal', 'Autentikasi gagal', 401);
  }
}

async function requireReporter(req, res, next) {
  const extracted = extractSessionToken(req);
  if (extracted && (extracted.source === 'cookie' || /^[A-Za-z0-9_-]{43}$/.test(extracted.token))) {
    try {
      const session = await AuthService.authenticateSessionToken(extracted.token);
      if (session) {
        const origin = req.get('origin');
        if (extracted.source === 'cookie' && (req.get('sec-fetch-site') === 'cross-site' || (origin &&
            origin !== `https://${req.get('host')}` && (process.env.NODE_ENV === 'production' || origin !== `http://${req.get('host')}`)))) {
          return res.apiError('Asal permintaan tidak diizinkan', 'Autentikasi gagal', 403);
        }
        req.user = { uid: AuthService.emailReporterId(session.user.id), role: session.user.role };
        req.reporterSession = { userId: session.user.id, sessionId: session.sessionId };
        return next();
      }
      if (extracted.source === 'bearer' || !req.headers.authorization) {
        return res.apiError('Sesi tidak valid atau telah berakhir', 'Autentikasi gagal', 401);
      }
    } catch (err) { return next(err); }
  }
  return verifyFirebaseToken(req, res, next);
}

/**
 * Dual authentication middleware: accepts User JWT OR Pilot/B2B API Key (X-API-Key).
 * Env PILOT_API_KEYS stay backward-compatible; DB-backed keys enforce monthly quotas & emit X-Quota-* headers.
 */
async function authenticateUserOrApiKey(req, res, next) {
  // 1. Check API Key first if header is present
  if (req.headers['x-api-key'] !== undefined) {
    try {
      const result = await ApiKeyService.authenticateAndMeter(req.headers['x-api-key'], {
        endpoint: req.originalUrl || req.path,
        method: req.method,
      });
      req.user = result.principal;
      req.apiKeyQuota = result.quota || null;
      if (result.quotaHeaders) {
        for (const [header, value] of Object.entries(result.quotaHeaders)) {
          res.setHeader(header, value);
        }
      }
      return next();
    } catch (err) {
      if (err?.quotaHeaders) {
        for (const [header, value] of Object.entries(err.quotaHeaders)) {
          res.setHeader(header, value);
        }
      }
      if (err?.statusCode === 429) {
        return res.status(429).json({
          error: err.code || 'QUOTA_EXCEEDED',
          message: err.message,
          statusCode: 429,
          ...(err.details || {}),
        });
      }
      return res.status(401).json({
        error: err?.code || 'API_KEY_INVALID',
        message: err?.message || 'API key tidak valid',
        statusCode: 401,
      });
    }
  }

  // 2. Otherwise require Bearer JWT
  return verifyFirebaseToken(req, res, next);
}

/**
 * Optional verification middleware (allows public access, attaches req.user if valid JWT/API key provided).
 */
async function optionalAuth(req, res, next) {
  if (req.headers['x-api-key']) {
    req.user = verifyPilotApiKeyHeader(req);
    return next();
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    req.user = null;
    return next();
  }

  try {
    const decoded = await decodeAndVerifyToken(authHeader);
    req.user = decoded ? await hydrateUserRole(decoded) : null;
  } catch {
    req.user = null;
  }
  next();
}

/**
 * Middleware to restrict route to specific roles.
 */
function requireRole(allowedRoles) {
  const normalizedAllowed = allowedRoles.map((r) => String(r).toLowerCase());
  return (req, res, next) => {
    if (!req.user) {
      return res.apiError('Autentikasi diperlukan', 'Autentikasi gagal', 401);
    }
    const role = String(req.user.role || 'user').toLowerCase();
    if (!normalizedAllowed.includes(role)) {
      return res.apiError('Hak akses tidak cukup', 'Akses ditolak', 403);
    }
    next();
  };
}

function sha256Digest(value) {
  return crypto.createHash('sha256').update(String(value)).digest();
}

/**
 * Unified admin protection middleware:
 * Accepts valid x-internal-api-key, DB-backed admin session cookie/Bearer, or admin JWT.
 */
async function requireAdmin(req, res, next) {
  res.setHeader('Cache-Control', 'private, no-store');

  const internalKeyHeader = req.headers['x-internal-api-key'];
  if (internalKeyHeader !== undefined) {
    const expected = process.env.SELIDIKI_INTERNAL_API_KEY?.trim();
    const actual = typeof internalKeyHeader === 'string' ? internalKeyHeader.trim() : '';
    if (!expected) {
      return res.status(503).json({
        error: 'SERVICE_UNAVAILABLE',
        message: 'Layanan belum dikonfigurasi.',
        statusCode: 503,
      });
    }
    if (!actual) {
      return res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'Autentikasi diperlukan.',
        statusCode: 401,
      });
    }
    if (!crypto.timingSafeEqual(sha256Digest(actual), sha256Digest(expected))) {
      return res.status(403).json({
        error: 'FORBIDDEN',
        message: 'Akses ditolak.',
        statusCode: 403,
      });
    }

    const extracted = extractSessionToken(req);
    if (extracted?.token) {
      try {
        const session = await AuthService.authenticateSessionToken(extracted.token);
        if (session?.user?.role === 'admin') {
          req.user = {
            uid: session.user.email,
            userId: session.user.id,
            email: session.user.email,
            full_name: session.user.full_name,
            role: 'admin',
            authType: 'internal_api_key',
          };
          return next();
        }
      } catch {
        // Fallback to internal-admin principal
      }
    }

    req.user = {
      uid: 'internal-admin',
      role: 'admin',
      authType: 'internal_api_key',
    };
    return next();
  }

  const extracted = extractSessionToken(req);
  if (extracted?.token) {
    try {
      const session = await AuthService.authenticateSessionToken(extracted.token);
      if (session) {
        if (String(session.user.role || '').toLowerCase() !== 'admin') {
          return res.status(403).json({
            error: 'FORBIDDEN',
            message: 'Akses khusus administrator.',
            statusCode: 403,
          });
        }
        req.user = {
          uid: session.user.email,
          userId: session.user.id,
          email: session.user.email,
          full_name: session.user.full_name,
          role: 'admin',
          authType: 'session',
        };
        return next();
      }
    } catch {
      return res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'Proses autentikasi gagal.',
        statusCode: 401,
      });
    }

    if (extracted.source === 'bearer') {
      try {
        const decoded = await decodeAndVerifyToken(`Bearer ${extracted.token}`);
        if (decoded) {
          const hydrated = await hydrateUserRole(decoded);
          if (String(hydrated.role || 'user').toLowerCase() !== 'admin') {
            return res.status(403).json({
              error: 'FORBIDDEN',
              message: 'Hak akses tidak cukup.',
              statusCode: 403,
            });
          }
          req.user = hydrated;
          return next();
        }
      } catch {
        // Fall through to 401
      }
    }
  }

  return res.status(401).json({
    error: 'UNAUTHORIZED',
    message: 'Autentikasi diperlukan.',
    statusCode: 401,
  });
}

module.exports = {
  verifyFirebaseToken,
  requireReporter,
  authenticateUserOrApiKey,
  optionalAuth,
  requireRole,
  requireAdmin,
};
