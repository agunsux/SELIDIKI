// services/publicStatsService.js
/**
 * PublicStatsService — 100% Real SQLite Public Telemetry with 60s In-Memory TTL Cache.
 *
 * Powers GET /api/v1/stats/public and the Homepage Live Data Infographics.
 * Zero hardcoded counts, zero PII, strict DI (services -> repositories -> sqliteDb).
 */
const { threatIntelRepo } = require('../repositories');
const verifiedService = require('./verifiedEntityService');

const DEFAULT_CACHE_TTL_MS = 60_000;

let cachedPayload = null;
let cacheExpiresAt = 0;

class PublicStatsService {
  static clearCache() {
    cachedPayload = null;
    cacheExpiresAt = 0;
  }

  static async getPublicStats({ bypassCache = false, ttlMs = DEFAULT_CACHE_TTL_MS } = {}) {
    const now = Date.now();
    if (!bypassCache && cachedPayload && now < cacheExpiresAt) {
      return cachedPayload;
    }

    const [stats, metadata] = await Promise.all([threatIntelRepo.getPublicStats(), verifiedService.metadata()]);
    stats.verified_whitelist = metadata.counts;
    stats.whitelist_metadata = metadata;
    stats.verified_whitelist_total = Object.values(metadata.counts || {}).reduce((sum, n) => sum + Number(n || 0), 0);
    cachedPayload = stats;
    cacheExpiresAt = now + ttlMs;
    return stats;
  }
}

module.exports = PublicStatsService;
