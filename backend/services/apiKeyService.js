// services/apiKeyService.js
/**
 * ApiKeyService — Commercial B2B API Key Lifecycle, Authentication & Monthly Quota Metering
 *
 * - Strictly enforces routes -> services -> repositories -> sqliteDb
 * - Backward compatible with env PILOT_API_KEYS (logs non-blocking ENV_PILOT usage)
 * - Stores ONLY key_prefix + SHA-256 key_hash (never persists plaintext keys)
 * - Returns raw slk_b2b_<32_hex> key strictly ONCE at creation
 */
const crypto = require('crypto');
const { apiKeyRepo, moderationAuditRepo } = require('../repositories');
const {
  ValidationError,
  UnauthorizedError,
  RateLimitError,
} = require('../utils/errors');

const VALID_PLANS = Object.freeze(['PILOT', 'UMKM_100', 'BUSINESS_500', 'CUSTOM']);
const VALID_STATUSES = Object.freeze(['ACTIVE', 'REVOKED']);
const DEFAULT_QUOTA_BY_PLAN = Object.freeze({
  PILOT: 100,
  UMKM_100: 100,
  BUSINESS_500: 500,
  CUSTOM: 100,
});

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function getCurrentBillingPeriod(now = new Date()) {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

function getNextQuotaResetIso(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0)).toISOString();
}

function hashApiKey(rawKey) {
  return crypto.createHash('sha256').update(String(rawKey)).digest('hex');
}

function getConfiguredEnvPilotKeys() {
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

function matchEnvPilotKey(rawKey) {
  const trimmed = typeof rawKey === 'string' ? rawKey.trim() : '';
  if (!trimmed) return null;
  for (const key of getConfiguredEnvPilotKeys()) {
    if (timingSafeKeyMatch(trimmed, key)) {
      const fingerprint = crypto.createHash('sha256').update(trimmed).digest('hex').slice(0, 16);
      return {
        uid: `pilot-key:${fingerprint}`,
        role: 'pilot',
        authType: 'api_key',
        keySource: 'ENV_PILOT',
      };
    }
  }
  return null;
}

class ApiKeyService {
  static getCurrentBillingPeriod(now = new Date()) {
    return getCurrentBillingPeriod(now);
  }

  static getNextQuotaResetIso(now = new Date()) {
    return getNextQuotaResetIso(now);
  }

  static hashApiKey(rawKey) {
    return hashApiKey(rawKey);
  }

  static matchEnvPilotKey(rawKey) {
    return matchEnvPilotKey(rawKey);
  }

  /**
   * Create a new B2B API key. Returns plaintext raw key ONCE; database stores prefix + hash only.
   */
  static async createApiKey({
    clientName,
    contactEmail,
    plan = 'PILOT',
    monthlyQuota,
    createdBy = 'admin',
  } = {}) {
    const cleanClient = typeof clientName === 'string' ? clientName.trim() : '';
    if (cleanClient.length < 2 || cleanClient.length > 255) {
      throw new ValidationError('Nama klien wajib diisi (2-255 karakter)', 'INVALID_CLIENT_NAME');
    }

    const cleanEmail = typeof contactEmail === 'string' ? contactEmail.trim().toLowerCase() : '';
    if (!cleanEmail || cleanEmail.length > 255 || !EMAIL_PATTERN.test(cleanEmail)) {
      throw new ValidationError('Email kontak tidak valid', 'INVALID_CONTACT_EMAIL');
    }

    const normalizedPlan = String(plan || 'PILOT').trim().toUpperCase();
    if (!VALID_PLANS.includes(normalizedPlan)) {
      throw new ValidationError(
        `Plan tidak valid. Pilihan: ${VALID_PLANS.join(', ')}`,
        'INVALID_PLAN'
      );
    }

    let resolvedQuota = DEFAULT_QUOTA_BY_PLAN[normalizedPlan];
    if (monthlyQuota !== undefined && monthlyQuota !== null && monthlyQuota !== '') {
      const parsed = Number(monthlyQuota);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1000000) {
        throw new ValidationError(
          'Kuota bulanan harus berupa bilangan bulat antara 1 sampai 1.000.000',
          'INVALID_MONTHLY_QUOTA'
        );
      }
      resolvedQuota = parsed;
    }

    const rawKey = `slk_b2b_${crypto.randomBytes(16).toString('hex')}`;
    const keyPrefix = rawKey.slice(0, 14);
    const keyHash = hashApiKey(rawKey);

    const record = await apiKeyRepo.create({
      clientName: cleanClient,
      contactEmail: cleanEmail,
      plan: normalizedPlan,
      keyPrefix,
      keyHash,
      monthlyQuota: resolvedQuota,
      createdBy: createdBy || 'admin',
    });

    await moderationAuditRepo.insert({
      action: 'API_KEY_CREATED',
      actorId: createdBy || 'admin',
      targetType: 'api_key',
      targetId: record.id,
      details: {
        clientName: record.clientName,
        plan: record.plan,
        monthlyQuota: record.monthlyQuota,
        keyPrefix: record.keyPrefix,
      },
    });

    return {
      apiKey: rawKey,
      record: {
        ...record,
        billingPeriod: getCurrentBillingPeriod(),
        usedCount: 0,
        remainingCount: record.monthlyQuota,
      },
    };
  }

  /**
   * Authenticate an X-API-Key header and meter monthly usage.
   * Env PILOT_API_KEYS take precedence for full BFF backward compatibility.
   */
  static async authenticateAndMeter(rawKey, { endpoint = '', method = 'POST', now = new Date() } = {}) {
    const trimmed = typeof rawKey === 'string' ? rawKey.trim() : '';
    if (!trimmed) {
      throw new UnauthorizedError('API key diperlukan', 'API_KEY_INVALID');
    }

    const billingPeriod = getCurrentBillingPeriod(now);
    const resetIso = getNextQuotaResetIso(now);

    // 1. Env-based PILOT_API_KEYS (backward-compatible pass + non-blocking usage log)
    const envPrincipal = matchEnvPilotKey(trimmed);
    if (envPrincipal) {
      Promise.resolve()
        .then(() =>
          apiKeyRepo.logEnvPilotUsage({
            endpoint,
            method,
            statusCode: 200,
            billingPeriod,
          })
        )
        .catch(() => {});

      return {
        authenticated: true,
        keySource: 'ENV_PILOT',
        principal: envPrincipal,
        quota: null,
        quotaHeaders: null,
      };
    }

    // 2. DB-backed B2B API keys (atomic monthly quota check + usage log)
    const keyHash = hashApiKey(trimmed);
    const result = await apiKeyRepo.consumeQuotaAndLog({
      keyHash,
      billingPeriod,
      endpoint,
      method,
      statusCode: 200,
    });

    if (!result.ok) {
      if (result.reason === 'REVOKED') {
        throw new UnauthorizedError('API key telah dicabut', 'API_KEY_REVOKED');
      }
      if (result.reason === 'QUOTA_EXCEEDED') {
        const err = new RateLimitError(
          'Kuota bulanan API key telah tercapai. Hubungi tim SELIDIKI untuk penyesuaian kuota. / Monthly API key quota exceeded.',
          'QUOTA_EXCEEDED',
          {
            quotaLimit: result.quotaLimit,
            quotaUsed: result.quotaUsed,
            billingPeriod: result.billingPeriod,
            quotaReset: resetIso,
          }
        );
        err.quotaHeaders = {
          'X-Quota-Limit': String(result.quotaLimit),
          'X-Quota-Remaining': '0',
          'X-Quota-Reset': resetIso,
        };
        throw err;
      }
      throw new UnauthorizedError('API key tidak valid', 'API_KEY_INVALID');
    }

    const quotaHeaders = {
      'X-Quota-Limit': String(result.quotaLimit),
      'X-Quota-Remaining': String(result.quotaRemaining),
      'X-Quota-Reset': resetIso,
    };

    return {
      authenticated: true,
      keySource: 'DB_KEY',
      principal: {
        uid: `b2b-key:${result.record.id}`,
        apiKeyId: result.record.id,
        clientName: result.record.clientName,
        plan: result.record.plan,
        role: 'pilot',
        authType: 'api_key',
        keySource: 'DB_KEY',
      },
      quota: {
        limit: result.quotaLimit,
        used: result.quotaUsed,
        remaining: result.quotaRemaining,
        reset: resetIso,
        billingPeriod: result.billingPeriod,
      },
      quotaHeaders,
    };
  }

  static async listApiKeys(now = new Date()) {
    const billingPeriod = getCurrentBillingPeriod(now);
    return apiKeyRepo.listWithMonthlyUsage(billingPeriod);
  }

  static async updateApiKey(id, { status, monthlyQuota, moderatorId = 'admin' } = {}) {
    const cleanId = String(id || '').trim();
    if (!cleanId) {
      throw new ValidationError('ID API key wajib diisi', 'INVALID_API_KEY_ID');
    }

    let normalizedStatus;
    if (status !== undefined) {
      normalizedStatus = String(status).trim().toUpperCase();
      if (!VALID_STATUSES.includes(normalizedStatus)) {
        throw new ValidationError(
          `Status tidak valid. Pilihan: ${VALID_STATUSES.join(', ')}`,
          'INVALID_API_KEY_STATUS'
        );
      }
    }

    let resolvedQuota;
    if (monthlyQuota !== undefined) {
      const parsed = Number(monthlyQuota);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1000000) {
        throw new ValidationError(
          'Kuota bulanan harus berupa bilangan bulat antara 1 sampai 1.000.000',
          'INVALID_MONTHLY_QUOTA'
        );
      }
      resolvedQuota = parsed;
    }

    if (normalizedStatus === undefined && resolvedQuota === undefined) {
      throw new ValidationError(
        'Minimal salah satu field "status" atau "monthlyQuota" harus diisi',
        'EMPTY_UPDATE'
      );
    }

    const updated = await apiKeyRepo.updateById(cleanId, {
      status: normalizedStatus,
      monthlyQuota: resolvedQuota,
    });

    await moderationAuditRepo.insert({
      action: normalizedStatus === 'REVOKED' ? 'API_KEY_REVOKED' : 'API_KEY_UPDATED',
      actorId: moderatorId || 'admin',
      targetType: 'api_key',
      targetId: updated.id,
      details: {
        status: updated.status,
        monthlyQuota: updated.monthlyQuota,
        keyPrefix: updated.keyPrefix,
      },
    });

    const billingPeriod = getCurrentBillingPeriod();
    const usedCount = await apiKeyRepo.getUsageCount(updated.id, billingPeriod);
    return {
      ...updated,
      billingPeriod,
      usedCount,
      remainingCount: Math.max(0, updated.monthlyQuota - usedCount),
    };
  }
}

ApiKeyService.VALID_PLANS = VALID_PLANS;
ApiKeyService.VALID_STATUSES = VALID_STATUSES;
ApiKeyService.DEFAULT_QUOTA_BY_PLAN = DEFAULT_QUOTA_BY_PLAN;

module.exports = ApiKeyService;
