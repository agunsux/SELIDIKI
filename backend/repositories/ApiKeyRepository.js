// repositories/ApiKeyRepository.js
/**
 * ApiKeyRepository — Manages DB-backed B2B API keys and atomic monthly usage metering.
 * Never returns key_hash in mapped records.
 */
const { v4: uuidv4 } = require('uuid');
const sqliteDb = require('./sqliteDb');
const { NotFoundError } = require('../utils/errors');

class ApiKeyRepository {
  async create({
    id = uuidv4(),
    clientName,
    contactEmail,
    plan = 'PILOT',
    keyPrefix,
    keyHash,
    monthlyQuota = 100,
    createdBy = null,
  }, trx = null) {
    const db = trx || (await sqliteDb.ensureReady());
    const now = new Date().toISOString();
    const record = {
      id,
      client_name: clientName,
      contact_email: contactEmail,
      plan,
      key_prefix: keyPrefix,
      key_hash: keyHash,
      monthly_quota: monthlyQuota,
      status: 'ACTIVE',
      created_by: createdBy || null,
      created_at: now,
      revoked_at: null,
      last_used_at: null,
    };
    await db('api_keys').insert(record);
    return this._mapKey(record);
  }

  async findById(id, trx = null) {
    const db = trx || (await sqliteDb.ensureReady());
    const row = await db('api_keys').where({ id: String(id) }).first();
    return row ? this._mapKey(row) : null;
  }

  async findByHash(keyHash, trx = null) {
    const db = trx || (await sqliteDb.ensureReady());
    const row = await db('api_keys').where({ key_hash: keyHash }).first();
    return row ? this._mapKey(row) : null;
  }

  /**
   * Atomically verifies key status, checks current billing period quota,
   * records usage log, and updates last_used_at within a single SQLite transaction.
   */
  async consumeQuotaAndLog({ keyHash, billingPeriod, endpoint, method, statusCode = 200 }) {
    const db = await sqliteDb.ensureReady();
    return db.transaction(async (trx) => {
      const row = await trx('api_keys').where({ key_hash: keyHash }).first();
      if (!row) {
        return { ok: false, reason: 'INVALID' };
      }
      if (String(row.status || '').toUpperCase() !== 'ACTIVE') {
        return { ok: false, reason: 'REVOKED', record: this._mapKey(row) };
      }

      const usageRow = await trx('api_usage_logs')
        .where({ api_key_id: row.id, billing_period: billingPeriod })
        .count('* as cnt')
        .first();
      const used = Number(usageRow?.cnt || 0);
      const limit = Number(row.monthly_quota) || 0;

      if (used >= limit) {
        return {
          ok: false,
          reason: 'QUOTA_EXCEEDED',
          record: this._mapKey(row),
          quotaLimit: limit,
          quotaUsed: used,
          billingPeriod,
        };
      }

      const now = new Date().toISOString();
      const [usageLogId] = await trx('api_usage_logs').insert({
        api_key_id: row.id,
        key_source: 'DB_KEY',
        endpoint: String(endpoint || '').slice(0, 255),
        method: String(method || 'GET').toUpperCase().slice(0, 16),
        status_code: statusCode,
        billing_period: billingPeriod,
        created_at: now,
      });

      await trx('api_keys')
        .where({ id: row.id })
        .update({ last_used_at: now });

      const nextUsed = used + 1;
      return {
        ok: true,
        usageLogId,
        record: this._mapKey({ ...row, last_used_at: now }),
        quotaLimit: limit,
        quotaUsed: nextUsed,
        quotaRemaining: Math.max(0, limit - nextUsed),
        billingPeriod,
      };
    });
  }

  async logEnvPilotUsage({ endpoint, method, statusCode = 200, billingPeriod }) {
    const db = await sqliteDb.ensureReady();
    await db('api_usage_logs').insert({
      api_key_id: null,
      key_source: 'ENV_PILOT',
      endpoint: String(endpoint || '').slice(0, 255),
      method: String(method || 'GET').toUpperCase().slice(0, 16),
      status_code: statusCode,
      billing_period: billingPeriod,
      created_at: new Date().toISOString(),
    });
  }

  async listWithMonthlyUsage(billingPeriod) {
    const db = await sqliteDb.ensureReady();
    const [keys, usageRows] = await Promise.all([
      db('api_keys').select(
        'id',
        'client_name',
        'contact_email',
        'plan',
        'key_prefix',
        'monthly_quota',
        'status',
        'created_by',
        'created_at',
        'revoked_at',
        'last_used_at'
      ).orderBy('created_at', 'desc'),
      db('api_usage_logs')
        .select('api_key_id')
        .where({ billing_period: billingPeriod })
        .whereNotNull('api_key_id')
        .count('* as cnt')
        .groupBy('api_key_id'),
    ]);

    const usageByKeyId = new Map(usageRows.map((u) => [u.api_key_id, Number(u.cnt || 0)]));
    return keys.map((row) => {
      const mapped = this._mapKey(row);
      const usedCount = usageByKeyId.get(mapped.id) || 0;
      return {
        ...mapped,
        billingPeriod,
        usedCount,
        remainingCount: Math.max(0, mapped.monthlyQuota - usedCount),
      };
    });
  }

  async getUsageCount(apiKeyId, billingPeriod) {
    const db = await sqliteDb.ensureReady();
    const row = await db('api_usage_logs')
      .where({ api_key_id: String(apiKeyId), billing_period: billingPeriod })
      .count('* as cnt')
      .first();
    return Number(row?.cnt || 0);
  }

  async updateById(id, { status, monthlyQuota }) {
    const db = await sqliteDb.ensureReady();
    const existing = await db('api_keys').where({ id: String(id) }).first();
    if (!existing) {
      throw new NotFoundError(`API key tidak ditemukan: ${id}`, 'API_KEY_NOT_FOUND');
    }

    const patch = {};
    if (status !== undefined) {
      const normalized = String(status).toUpperCase();
      patch.status = normalized;
      patch.revoked_at = normalized === 'REVOKED' ? (existing.revoked_at || new Date().toISOString()) : null;
    }
    if (monthlyQuota !== undefined) {
      patch.monthly_quota = Number(monthlyQuota);
    }

    if (Object.keys(patch).length > 0) {
      await db('api_keys').where({ id: String(id) }).update(patch);
    }
    const updated = await db('api_keys').where({ id: String(id) }).first();
    return this._mapKey(updated);
  }

  async getMetrics(billingPeriod) {
    const db = await sqliteDb.ensureReady();
    const [activeKeysRow, b2bLookupsRow] = await Promise.all([
      db('api_keys').where({ status: 'ACTIVE' }).count('* as cnt').first(),
      db('api_usage_logs')
        .where({ billing_period: billingPeriod, key_source: 'DB_KEY' })
        .count('* as cnt')
        .first(),
    ]);
    return {
      b2bKeysActive: Number(activeKeysRow?.cnt || 0),
      b2bLookupsThisMonth: Number(b2bLookupsRow?.cnt || 0),
    };
  }

  _mapKey(row) {
    return {
      id: row.id,
      clientName: row.client_name,
      contactEmail: row.contact_email,
      plan: row.plan,
      keyPrefix: row.key_prefix,
      monthlyQuota: Number(row.monthly_quota) || 0,
      status: String(row.status || 'ACTIVE').toUpperCase(),
      createdBy: row.created_by || null,
      createdAt: row.created_at,
      revokedAt: row.revoked_at || null,
      lastUsedAt: row.last_used_at || null,
    };
  }
}

module.exports = new ApiKeyRepository();
