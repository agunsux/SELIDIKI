// services/quotaGuardService.js
/**
 * QuotaGuardService — Lightweight SQLite-backed daily quota guard.
 * Protects public endpoints and bot channels without paid external stores (Redis).
 * Strictly hashes actor identifiers (IP/sender) using HMAC-SHA256 before persistence.
 */
const { quotaGuardRepo } = require('../repositories');
const EntityNormalizer = require('../utils/entityNormalizer');

function parsePositiveInt(raw, fallback) {
  const parsed = Number.parseInt(String(raw ?? ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function getDayUtc(now = new Date()) {
  const date = now instanceof Date ? now : new Date(now);
  return date.toISOString().slice(0, 10); // YYYY-MM-DD
}

function getNextUtcResetIso(now = new Date()) {
  const date = now instanceof Date ? now : new Date(now);
  const next = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1, 0, 0, 0));
  return next.toISOString();
}

function resolveScopeLimit(scope, env = process.env) {
  const upper = String(scope || '').toUpperCase();
  if (upper.startsWith('BOT_')) {
    return parsePositiveInt(env.BOT_DAILY_QUOTA_MAX, 25);
  }
  return parsePositiveInt(env.PUBLIC_DAILY_QUOTA_MAX, 500);
}

class QuotaGuardService {
  static getDayUtc(now = new Date()) {
    return getDayUtc(now);
  }

  static resolveActorKey(req) {
    if (req.user?.uid) return `uid:${req.user.uid}`;
    if (req.user?.phoneHash) return `ph:${req.user.phoneHash}`;
    if (req.apiKeyRecord?.id) return `key:${req.apiKeyRecord.id}`;
    const forwarded = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
    const ip = forwarded || req.ip || req.socket?.remoteAddress || 'unknown';
    return `ip:${ip}`;
  }

  /**
   * Check & atomically increment a daily quota bucket.
   */
  static async consumeDailyQuota({ scope, actorId, limit = null, now = new Date() }) {
    const normalizedScope = String(scope || 'public_api').trim().toLowerCase();
    const maxLimit = Number.isFinite(Number(limit)) && Number(limit) > 0
      ? Math.floor(Number(limit))
      : resolveScopeLimit(normalizedScope);
    const dayUtc = getDayUtc(now);
    const actorHash = EntityNormalizer.computeScopedHash(`quota:${normalizedScope}`, String(actorId || 'anon'));

    const used = await quotaGuardRepo.incrementAndGet({
      scope: normalizedScope,
      actorHash,
      dayUtc,
    });

    const allowed = used <= maxLimit;
    return {
      allowed,
      used,
      limit: maxLimit,
      remaining: Math.max(0, maxLimit - used),
      dayUtc,
      resetAt: getNextUtcResetIso(now),
    };
  }

  /**
   * Read current daily usage without incrementing (used by bots before checking).
   */
  static async checkDailyQuota({ scope, actorId, limit = null, now = new Date() }) {
    const normalizedScope = String(scope || 'bot_channel').trim().toLowerCase();
    const maxLimit = Number.isFinite(Number(limit)) && Number(limit) > 0
      ? Math.floor(Number(limit))
      : resolveScopeLimit(normalizedScope);
    const dayUtc = getDayUtc(now);
    const actorHash = EntityNormalizer.computeScopedHash(`quota:${normalizedScope}`, String(actorId || 'anon'));

    const used = await quotaGuardRepo.getCount({
      scope: normalizedScope,
      actorHash,
      dayUtc,
    });

    return {
      allowed: used < maxLimit,
      used,
      limit: maxLimit,
      remaining: Math.max(0, maxLimit - used),
      dayUtc,
      resetAt: getNextUtcResetIso(now),
    };
  }

  /**
   * Express middleware enforcing a lightweight daily quota per hashed actor/IP.
   */
  static middleware(scope = 'public_api') {
    return async (req, res, next) => {
      try {
        const actorId = QuotaGuardService.resolveActorKey(req);
        const quota = await QuotaGuardService.consumeDailyQuota({ scope, actorId });
        res.set('X-Daily-Quota-Limit', String(quota.limit));
        res.set('X-Daily-Quota-Remaining', String(quota.remaining));
        res.set('X-Daily-Quota-Reset', quota.resetAt);

        if (!quota.allowed) {
          return res.status(429).json({
            error: 'DAILY_QUOTA_EXCEEDED',
            message: 'Batas kuota harian tercapai untuk melindungi layanan Beta gratis. Coba lagi besok (UTC).',
            statusCode: 429,
            resetAt: quota.resetAt,
          });
        }
        return next();
      } catch (err) {
        return next(err);
      }
    };
  }
}

module.exports = QuotaGuardService;
