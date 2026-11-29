// services/bankValidationService.js
/**
 * BankValidationService — Cached wrapper around ProviderRegistry for bank account validation.
 *
 * - Registers BankAccountValidationAdapter into ProviderRegistry
 * - Checks memory cache (CacheProvider) + persistent DB cache (bankValidationCacheRepo)
 *   keyed by deterministic lookupHash (BANK_CODE:ACCOUNT_NUMBER) to prevent duplicate paid hits
 * - Gracefully degrades to { accountHolderName: null, nameValidated: false } if disabled/unavailable
 */

const ProviderRegistry = require('../providers/ProviderRegistry');
const BankAccountValidationAdapter = require('../providers/adapters/BankAccountValidationAdapter');
const CacheProvider = require('../utils/cacheProvider');
const { bankValidationCacheRepo } = require('../repositories');
const { paidApiCallsEnabled } = require('../config/paidApiCalls');

const DEFAULT_PROVIDER_ID = new BankAccountValidationAdapter().id;
const CAPABILITY = 'bank_account_validation';
const CATEGORY = 'bank';
const VALIDATED_TTL_SECONDS = 24 * 60 * 60; // 24h
const UNVALIDATED_TTL_SECONDS = 60 * 60;    // 1h

function ensureDefaultProviderRegistered() {
  if (!ProviderRegistry.get(DEFAULT_PROVIDER_ID)) {
    const adapter = new BankAccountValidationAdapter();
    ProviderRegistry.register({
      id: DEFAULT_PROVIDER_ID,
      version: '1.0.0',
      category: CATEGORY,
      capabilities: [CAPABILITY],
      timeout: BankAccountValidationAdapter.timeoutMs,
      rateLimit: 60,
      enabled: true,
      priority: 100,
      adapter,
    });
  }
}

ensureDefaultProviderRegistered();

class BankValidationService {
  /**
   * Validate a normalized bank/e-wallet account with 2-tier caching.
   * @param {{ bankCode: string, accountNumber: string, lookupHash: string }} params
   * @returns {Promise<{ accountHolderName: string|null, nameValidated: boolean, cached: boolean, providerId: string|null }>}
   */
  static async validateAccount({ bankCode, accountNumber, lookupHash }) {
    ensureDefaultProviderRegistered();

    if ((!paidApiCallsEnabled() && process.env.NODE_ENV !== 'test') || !bankCode || !accountNumber || !lookupHash) {
      return {
        accountHolderName: null,
        nameValidated: false,
        cached: false,
        providerId: null,
      };
    }

    const memKey = `bank_validation:${lookupHash}`;

    // 1. Fast memory/Redis cache check
    try {
      const memHit = await CacheProvider.get(memKey);
      if (memHit) {
        return {
          accountHolderName: memHit.accountHolderName || null,
          nameValidated: Boolean(memHit.nameValidated),
          cached: true,
          providerId: memHit.providerId || null,
        };
      }
    } catch {
      // Cache failure must not break lookup
    }

    // 2. Persistent DB cache check (survives process restarts, avoids duplicate paid API hits)
    try {
      const dbHit = await bankValidationCacheRepo.get(lookupHash);
      if (dbHit) {
        const result = {
          accountHolderName: dbHit.accountHolderName || null,
          nameValidated: Boolean(dbHit.nameValidated),
          cached: true,
          providerId: dbHit.providerId || null,
        };
        await CacheProvider.set(memKey, result, 300).catch(() => {});
        return result;
      }
    } catch {
      // DB cache failure must not break lookup
    }

    // 3. Resolve best active provider from ProviderRegistry
    const providerEntry = ProviderRegistry.resolve(CAPABILITY, CATEGORY);
    if (!providerEntry || !providerEntry.adapter || typeof providerEntry.adapter.lookup !== 'function') {
      return {
        accountHolderName: null,
        nameValidated: false,
        cached: false,
        providerId: null,
      };
    }

    let timeoutTimer = null;
    try {
      const timeoutMs = providerEntry.timeout || 4000;
      const lookupResult = await Promise.race([
        providerEntry.adapter.lookup({ bankCode, accountNumber, lookupHash }),
        new Promise((_, reject) => {
          timeoutTimer = setTimeout(
            () => reject(new Error('Bank validation provider timeout')),
            timeoutMs
          );
          timeoutTimer.unref?.();
        }),
      ]);

      const normalizedResult = {
        accountHolderName: lookupResult?.accountHolderName || null,
        nameValidated: Boolean(lookupResult?.nameValidated),
        cached: false,
        providerId: providerEntry.id,
      };

      // Cache real provider responses (skip caching disabled fallback when unconfigured so enabling later works immediately)
      const isFallback = Boolean(lookupResult?.fallback);
      if (!isFallback) {
        const ttl = normalizedResult.nameValidated
          ? VALIDATED_TTL_SECONDS
          : UNVALIDATED_TTL_SECONDS;
        await CacheProvider.set(memKey, normalizedResult, ttl).catch(() => {});
        await bankValidationCacheRepo
          .set({
            lookupKey: lookupHash,
            bankCode,
            accountHolderName: normalizedResult.accountHolderName,
            nameValidated: normalizedResult.nameValidated,
            providerId: providerEntry.id,
            ttlSeconds: ttl,
          })
          .catch(() => {});
      }

      return normalizedResult;
    } catch {
      providerEntry.errorCount = (providerEntry.errorCount || 0) + 1;
      return {
        accountHolderName: null,
        nameValidated: false,
        cached: false,
        providerId: providerEntry.id,
      };
    } finally {
      if (timeoutTimer) clearTimeout(timeoutTimer);
    }
  }

  /**
   * Clear memory + DB cache for a specific lookupHash (useful for tests/invalidation).
   */
  static async invalidateCache(lookupHash) {
    try {
      if (CacheProvider._memory) {
        CacheProvider._memory.delete(`bank_validation:${lookupHash}`);
      }
    } catch {
      // ignore
    }
    try {
      await bankValidationCacheRepo.delete(lookupHash);
    } catch {
      // ignore
    }
  }
}

BankValidationService.DEFAULT_PROVIDER_ID = DEFAULT_PROVIDER_ID;
BankValidationService.CAPABILITY = CAPABILITY;
BankValidationService.CATEGORY = CATEGORY;

module.exports = BankValidationService;
