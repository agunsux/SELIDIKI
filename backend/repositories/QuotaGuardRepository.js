// repositories/QuotaGuardRepository.js
/**
 * QuotaGuardRepository — Lightweight SQLite-backed daily quota counter.
 * Stores strictly scoped HMAC hashes (never raw IP addresses or phone numbers).
 */
const sqliteDb = require('./sqliteDb');

class QuotaGuardRepository {
  async incrementAndGet({ scope, actorHash, dayUtc }) {
    const db = await sqliteDb.ensureReady();
    const quotaKey = `${scope}:${dayUtc}:${actorHash}`;
    const now = new Date().toISOString();

    await db.raw(
      `INSERT INTO daily_quota_usage (quota_key, scope, day_utc, hit_count, updated_at)
       VALUES (?, ?, ?, 1, ?)
       ON CONFLICT(quota_key) DO UPDATE SET
         hit_count = daily_quota_usage.hit_count + 1,
         updated_at = excluded.updated_at`,
      [quotaKey, scope, dayUtc, now]
    );

    const row = await db('daily_quota_usage')
      .select('hit_count')
      .where({ quota_key: quotaKey })
      .first();

    return Number(row?.hit_count || 0);
  }

  async getCount({ scope, actorHash, dayUtc }) {
    const db = await sqliteDb.ensureReady();
    const quotaKey = `${scope}:${dayUtc}:${actorHash}`;
    const row = await db('daily_quota_usage')
      .select('hit_count')
      .where({ quota_key: quotaKey })
      .first();
    return Number(row?.hit_count || 0);
  }

  async pruneOlderThan(cutoffDayUtc) {
    const db = await sqliteDb.ensureReady();
    return db('daily_quota_usage').where('day_utc', '<', cutoffDayUtc).del();
  }
}

module.exports = new QuotaGuardRepository();
