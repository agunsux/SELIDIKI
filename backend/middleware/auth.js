// middleware/auth.js
const crypto = require('crypto');
const { getAuth } = require('firebase-admin/auth');
const jwt = require('jsonwebtoken');
const UserService = require('../services/userService');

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

/**
 * Dual authentication middleware: accepts User JWT OR Pilot API Key (X-API-Key).
 */
async function authenticateUserOrApiKey(req, res, next) {
  // 1. Check Pilot API Key first if header is present
  if (req.headers['x-api-key']) {
    const pilotPrincipal = verifyPilotApiKeyHeader(req);
    if (pilotPrincipal) {
      req.user = pilotPrincipal;
      return next();
    }
    return res.apiError('Pilot API Key tidak valid', 'Autentikasi gagal', 401);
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

module.exports = {
  verifyFirebaseToken,
  authenticateUserOrApiKey,
  optionalAuth,
  requireRole,
};
