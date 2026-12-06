// services/seedSyncService.js
/**
 * SeedSyncService — Curated public/external data synchronization pipeline.
 *
 * Called by protected POST /api/v1/internal/seed-sync (e.g., from GitHub Actions).
 * - Validates and normalizes incoming items (max 200 per request)
 * - Tags every record with source: 'auto_extracted' and low initial confidence (25)
 * - Inserts strictly as PENDING (never bypasses moderation into public approved risk score)
 * - Deduplicates idempotently via deterministic trackingId and (entityId, reporterId)
 */
const crypto = require('crypto');
const { entityRepo, communityReportRepo, threatIntelRepo } = require('../repositories');
const ThreatFeedSyncService = require('./threatFeedSyncService');
const PublicStatsService = require('./publicStatsService');
const EntityNormalizer = require('../utils/entityNormalizer');
const { ValidationError } = require('../utils/errors');

const MAX_BATCH_ITEMS = 200;
const INITIAL_AUTO_CONFIDENCE = 25;
const ALLOWED_CATEGORIES = new Set([
  'marketplace_scam',
  'fake_investment',
  'illegal_loan',
  'phishing',
  'fake_cs',
  'apk_malware',
  'romance_scam',
  'social_engineering',
  'dp_scam',
  'cod_scam',
  'other',
]);

function deterministicTrackingId(origin, externalId, lookupHash) {
  const digest = crypto
    .createHash('sha256')
    .update(`${origin}|${externalId}|${lookupHash}`)
    .digest('hex')
    .slice(0, 16)
    .toUpperCase();
  return `SYNC-${digest}`;
}

function sanitizeCategory(raw) {
  const normalized = String(raw || 'other').trim().toLowerCase();
  return ALLOWED_CATEGORIES.has(normalized) ? normalized : 'other';
}

class SeedSyncService {
  static async syncFeeds(options = {}) {
    const result = await ThreatFeedSyncService.syncAllFeeds(options);
    PublicStatsService.clearCache();
    return result;
  }

  static async syncBatch(payload = {}) {
    if (payload && payload.mode === 'feeds') {
      return SeedSyncService.syncFeeds({
        sources: Array.isArray(payload.sources) ? payload.sources : undefined,
      });
    }

    if (payload && payload.mode === 'threat_entities') {
      const items = Array.isArray(payload.items) ? payload.items : [];
      if (items.length === 0 || items.length > 2000) {
        throw new ValidationError('Field "items" untuk threat_entities harus berisi 1-2000 entri', 'INVALID_THREAT_BATCH');
      }
      const sourceName = String(payload.source || 'curated_seed').trim().slice(0, 64);
      const sourceType = String(payload.sourceType || 'threat_feed').trim().slice(0, 32);
      const records = [];
      let invalid = 0;

      for (const item of items) {
        try {
          if (item.url || item.domain) {
            const norm = EntityNormalizer.normalizeUrlOrDomain(item.url || item.domain);
            records.push({
              entityType: 'URL_DOMAIN',
              lookupHash: norm.lookupHash,
              maskedDisplay: norm.maskedDisplay,
              riskScore: Number(item.riskScore) || 75,
              primaryCategory: String(item.category || 'phishing_url').trim(),
              sourceType,
              sourceName,
              normalizedDomain: norm.domain,
              externalRef: item.externalRef || null,
              lastSeenAt: item.lastSeenAt || new Date().toISOString(),
            });
          } else if (item.name) {
            const norm = EntityNormalizer.normalizeEntityName(item.name);
            records.push({
              entityType: 'ILLEGAL_ENTITY',
              lookupHash: norm.lookupHash,
              maskedDisplay: norm.displayName,
              riskScore: Number(item.riskScore) || 80,
              primaryCategory: String(item.category || 'pinjol_ilegal').trim(),
              sourceType: sourceName === 'ojk_satgas_pasti' ? 'regulatory_list' : sourceType,
              sourceName,
              normalizedName: norm.normalizedName,
              externalRef: item.externalRef || null,
              lastSeenAt: item.lastSeenAt || new Date().toISOString(),
            });
          } else {
            invalid++;
          }
        } catch {
          invalid++;
        }
      }

      const startedAt = new Date().toISOString();
      const upsertResult = await threatIntelRepo.upsertThreatEntitiesBatch(records);
      await threatIntelRepo.recordSyncRun({
        sourceName,
        sourceLabel: payload.sourceLabel || sourceName,
        feedUrl: 'internal:seed-sync',
        status: 'SUCCESS',
        recordsFetched: items.length,
        recordsIngested: upsertResult.ingested,
        recordsUpdated: upsertResult.updated,
        recordsSkipped: upsertResult.skipped + invalid,
        durationMs: 0,
        startedAt,
      });
      PublicStatsService.clearCache();
      return {
        mode: 'threat_entities',
        source: sourceName,
        accepted: records.length,
        inserted: upsertResult.ingested,
        updated: upsertResult.updated,
        skipped: upsertResult.skipped,
        invalid,
      };
    }

    const rawItems = Array.isArray(payload.items)
      ? payload.items
      : Array.isArray(payload.cases)
        ? payload.cases
        : null;

    if (!rawItems || rawItems.length === 0) {
      throw new ValidationError('Field "items" wajib berupa array berisi minimal 1 entri', 'MISSING_SYNC_ITEMS');
    }
    if (rawItems.length > MAX_BATCH_ITEMS) {
      throw new ValidationError(
        `Maksimal ${MAX_BATCH_ITEMS} entri per permintaan sinkronisasi`,
        'SYNC_BATCH_TOO_LARGE'
      );
    }

    const origin = String(payload.origin || 'github_actions_sync').trim().slice(0, 80) || 'github_actions_sync';
    const reporterHash = EntityNormalizer.computeScopedHash('seed_sync_origin', origin).slice(0, 24);
    const reporterId = `auto_extracted:${reporterHash}`;
    const syncedAt = new Date().toISOString();

    const records = [];
    const seenTrackingIds = new Set();
    let invalid = 0;

    for (let index = 0; index < rawItems.length; index++) {
      const item = rawItems[index];
      if (!item || typeof item !== 'object') {
        invalid++;
        continue;
      }

      const externalId = String(item.id || item.externalId || `item-${index}`).trim().slice(0, 80);
      const category = sanitizeCategory(item.category);
      const province = item.province ? String(item.province).trim().slice(0, 64) : null;
      const description = item.description ? String(item.description).trim().slice(0, 1000) : null;
      const sourceRef = item.sourceRef ? String(item.sourceRef).trim().slice(0, 250) : null;

      const candidates = [];
      if (item.entityType && item.value) {
        try {
          candidates.push(EntityNormalizer.normalizeEntity(item.entityType, item.value, item.bankCode || null));
        } catch {
          // Handled below if no candidates normalize
        }
      } else {
        if (item.phone) {
          try {
            candidates.push(EntityNormalizer.normalizePhone(item.phone));
          } catch {
            // Skip invalid phone candidate
          }
        }
        if (item.account && item.bankCode) {
          try {
            candidates.push(EntityNormalizer.normalizeBankAccount(item.account, item.bankCode));
          } catch {
            // Skip invalid bank candidate
          }
        }
      }

      if (candidates.length === 0) {
        invalid++;
        continue;
      }

      for (const normalized of candidates) {
        const trackingId = deterministicTrackingId(origin, externalId, normalized.lookupHash);
        if (seenTrackingIds.has(trackingId)) continue;
        seenTrackingIds.add(trackingId);

        records.push({
          trackingId,
          entityType: normalized.type,
          lookupHash: normalized.lookupHash,
          bankCode: normalized.bankCode || null,
          maskedDisplay: normalized.maskedDisplay,
          reporterId,
          category,
          province,
          description,
          confidence: INITIAL_AUTO_CONFIDENCE,
          evidence: {
            source: 'auto_extracted',
            origin,
            externalId,
            sourceRef,
            syncedAt,
          },
        });
      }
    }

    if (records.length === 0) {
      return {
        accepted: 0,
        inserted: 0,
        skipped: 0,
        invalid,
        source: 'auto_extracted',
        initialStatus: 'PENDING',
        initialConfidence: INITIAL_AUTO_CONFIDENCE,
      };
    }

    const { inserted, skipped } = await communityReportRepo.insertSeedReports(records, entityRepo);
    PublicStatsService.clearCache();

    return {
      accepted: records.length,
      inserted,
      skipped,
      invalid,
      source: 'auto_extracted',
      initialStatus: 'PENDING',
      initialConfidence: INITIAL_AUTO_CONFIDENCE,
    };
  }
}

module.exports = SeedSyncService;
