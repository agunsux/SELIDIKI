'use strict';

/**
 * SocialSignalService — Anti-Defamation Multi-Author Staging & Promotion Engine.
 *
 * Enforces:
 *  - Zero raw PII & zero raw tweets stored in SQLite
 *  - Server-side HMAC-SHA256 hashing via EntityNormalizer (secret never leaves VPS)
 *  - Minimum distinct author threshold (MIN_DISTINCT_AUTHORS = 3 within 90 days)
 *  - Monthly promotion cap (MAX_MONTHLY_PROMOTIONS = 500)
 *  - Conservative initial risk score (30 = PERLU_DIWASPADAI, never definitive accusation)
 *  - Strict DI: routes -> services -> repositories -> sqliteDb
 */
const { socialSignalRepo } = require('../repositories');
const EntityNormalizer = require('../utils/entityNormalizer');
const { hashAuthorId, isOfficialExcludedPhone } = require('../utils/socialTextExtractor');
const PublicStatsService = require('./publicStatsService');
const { ValidationError } = require('../utils/errors');

const MIN_DISTINCT_AUTHORS = 3;
const PROMOTION_WINDOW_DAYS = 90;
const MAX_MONTHLY_PROMOTIONS = 500;
const MAX_BATCH_SIGNALS = 2000;
const INITIAL_SOCIAL_RISK_SCORE = 30;
const ALLOWED_HINTS = new Set(['penipuan_belanja', 'investasi', 'pinjol', 'lainnya']);
const ALLOWED_PROVIDERS = new Set(['twitterapi_io', 'apify', 'manual_test']);

function sanitizeHint(raw) {
  const value = String(raw || 'lainnya').trim().toLowerCase();
  return ALLOWED_HINTS.has(value) ? value : 'lainnya';
}

function sanitizeProvider(raw) {
  const value = String(raw || 'twitterapi_io').trim().toLowerCase();
  return ALLOWED_PROVIDERS.has(value) ? value : 'twitterapi_io';
}

function sanitizeIso(raw, fallbackIso) {
  if (!raw) return fallbackIso;
  const parsed = Date.parse(String(raw));
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : fallbackIso;
}

class SocialSignalService {
  static async ingestSignals({
    signals,
    provider = 'twitterapi_io',
    tweetsScanned = 0,
    dryRun = false,
    nowIso = new Date().toISOString(),
  } = {}) {
    if (!Array.isArray(signals)) {
      throw new ValidationError('Field "signals" wajib berupa array', 'INVALID_SOCIAL_SIGNALS');
    }
    if (signals.length > MAX_BATCH_SIGNALS) {
      throw new ValidationError(
        `Maksimal ${MAX_BATCH_SIGNALS} sinyal per batch ingest`,
        'SOCIAL_SIGNAL_BATCH_TOO_LARGE'
      );
    }

    const cleanProvider = sanitizeProvider(provider);
    const rowsToStage = [];
    let invalidCount = 0;

    for (const item of signals) {
      if (!item || typeof item !== 'object') {
        invalidCount++;
        continue;
      }

      const rawType = String(item.entity_type || item.entityType || '').trim().toLowerCase();
      const rawValue = String(item.normalized_value ?? item.value ?? '').trim();
      const rawAuthor = String(item.author_hash ?? item.authorHash ?? '').trim();
      const authorHash = hashAuthorId(rawAuthor);

      if (!rawValue || !authorHash || !['phone', 'bank_account'].includes(rawType)) {
        invalidCount++;
        continue;
      }

      try {
        if (rawType === 'phone') {
          const norm = EntityNormalizer.normalizePhone(rawValue);
          if (isOfficialExcludedPhone(norm.canonical)) {
            invalidCount++;
            continue;
          }
          rowsToStage.push({
            entityType: 'phone',
            entityHash: norm.lookupHash,
            bankCode: null,
            maskedDisplay: norm.maskedDisplay,
            authorHash,
            scamHint: sanitizeHint(item.scam_hint || item.scamHint),
            seenAt: sanitizeIso(item.seen_at || item.seenAt, nowIso),
            sourceProvider: cleanProvider,
          });
        } else {
          const rawBank = item.bank_code || item.bankCode || null;
          const norm = EntityNormalizer.normalizeBankAccount(rawValue, rawBank);
          rowsToStage.push({
            entityType: 'bank_account',
            entityHash: norm.lookupHash,
            bankCode: norm.bankCode,
            maskedDisplay: norm.maskedDisplay,
            authorHash,
            scamHint: sanitizeHint(item.scam_hint || item.scamHint),
            seenAt: sanitizeIso(item.seen_at || item.seenAt, nowIso),
            sourceProvider: cleanProvider,
          });
        }
      } catch {
        invalidCount++;
      }
    }

    if (dryRun) {
      return {
        dryRun: true,
        provider: cleanProvider,
        tweetsScanned: Number(tweetsScanned) || 0,
        acceptedCount: rowsToStage.length,
        stagedCount: 0,
        promotedCount: 0,
        skippedCount: invalidCount,
        invalidCount,
        minDistinctAuthors: MIN_DISTINCT_AUTHORS,
      };
    }

    const { stagedCount, skippedCount } = await socialSignalRepo.stageSignalsBatch(rowsToStage);

    // Enforce monthly cap across runs
    const monthPrefix = nowIso.slice(0, 7);
    const alreadyPromotedThisMonth = await socialSignalRepo.countPromotedInMonth(monthPrefix);
    const remainingBudget = Math.max(0, MAX_MONTHLY_PROMOTIONS - alreadyPromotedThisMonth);

    let promotedCount = 0;
    let refreshedCount = 0;
    if (remainingBudget > 0) {
      const candidates = await socialSignalRepo.findPromotionCandidates({
        minDistinctAuthors: MIN_DISTINCT_AUTHORS,
        windowDays: PROMOTION_WINDOW_DAYS,
        limit: remainingBudget,
        nowIso,
      });
      const promoResult = await socialSignalRepo.promoteCandidatesToEntities(candidates, {
        nowIso,
        initialRiskScore: INITIAL_SOCIAL_RISK_SCORE,
      });
      promotedCount = promoResult.promotedCount;
      refreshedCount = promoResult.refreshedCount;
    }

    if (promotedCount > 0 || refreshedCount > 0) {
      PublicStatsService.clearCache();
    }

    return {
      dryRun: false,
      provider: cleanProvider,
      tweetsScanned: Number(tweetsScanned) || 0,
      stagedCount,
      promotedCount,
      refreshedCount,
      skippedCount: skippedCount + invalidCount,
      invalidCount,
      minDistinctAuthors: MIN_DISTINCT_AUTHORS,
    };
  }
}

SocialSignalService.MIN_DISTINCT_AUTHORS = MIN_DISTINCT_AUTHORS;
SocialSignalService.PROMOTION_WINDOW_DAYS = PROMOTION_WINDOW_DAYS;
SocialSignalService.MAX_MONTHLY_PROMOTIONS = MAX_MONTHLY_PROMOTIONS;
SocialSignalService.INITIAL_SOCIAL_RISK_SCORE = INITIAL_SOCIAL_RISK_SCORE;

module.exports = SocialSignalService;
