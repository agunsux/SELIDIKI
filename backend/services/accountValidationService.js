// services/accountValidationService.js
/**
 * AccountValidationService — Neutral, Cached Bank Account Name Validation Adapter (v1.14)
 *
 * Design rules:
 * - Zero paid API calls by default (Rp 0): if ACCOUNT_VALIDATION_PROVIDER or
 *   ACCOUNT_VALIDATION_API_KEY is unset, gracefully returns status: 'not_configured'.
 * - Persistent SQLite cache via bankValidationCacheRepo keyed by HMAC lookupHash.
 * - Name match/mismatch is ALWAYS surfaced as a NEUTRAL informational signal,
 *   never as proof of fraud or a definitive accusation.
 * - Never logs raw account numbers or API keys.
 */

const { bankValidationCacheRepo } = require('../repositories');
const CacheProvider = require('../utils/cacheProvider');

const VALIDATED_TTL_SECONDS = 24 * 60 * 60;
const UNVALIDATED_TTL_SECONDS = 60 * 60;

const NEUTRAL_NOT_CONFIGURED_NOTE =
  'Validasi nama pemilik rekening otomatis belum diaktifkan (Rp 0). Pastikan nama penerima di layar konfirmasi aplikasi bank sesuai dengan identitas penjual sebelum menekan transfer.';

const NEUTRAL_MISMATCH_NOTE =
  'Nama pemilik rekening berbeda dengan nama penjual yang Anda masukkan. Ini bersifat informasi netral — rekening bisa milik keluarga, kasir, atau badan usaha. Konfirmasi kembali melalui kanal resmi sebelum transfer.';

const NEUTRAL_PARTIAL_NOTE =
  'Nama pemilik rekening sebagian cocok dengan nama penjual yang Anda masukkan. Pastikan kembali kecocokannya pada layar konfirmasi bank sebelum transfer.';

const NEUTRAL_MATCH_NOTE =
  'Nama pemilik rekening sesuai dengan nama penjual yang Anda masukkan. Tetap lakukan verifikasi konteks transaksi sebelum transfer.';

const NEUTRAL_UNAVAILABLE_NOTE =
  'Layanan validasi nama rekening sedang tidak tersedia. Periksa nama penerima secara manual di aplikasi bank sebelum transfer.';

function normalizePersonName(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\b(pt|cv|ud|tbk|bpk|ibu|kak|mas|mba|mbak|pak|bu|sdr|sdri|h|hj)\.?\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function compareAccountNames(sellerName, accountHolderName) {
  const normSeller = normalizePersonName(sellerName);
  const normHolder = normalizePersonName(accountHolderName);
  if (!normSeller || !normHolder) return null;
  if (normSeller === normHolder || normHolder.includes(normSeller) || normSeller.includes(normHolder)) {
    return 'match';
  }
  const sellerTokens = new Set(normSeller.split(' ').filter((t) => t.length >= 2));
  const holderTokens = new Set(normHolder.split(' ').filter((t) => t.length >= 2));
  if (sellerTokens.size === 0 || holderTokens.size === 0) return null;
  let overlap = 0;
  for (const token of sellerTokens) {
    if (holderTokens.has(token)) overlap += 1;
  }
  if (overlap > 0) return 'partial';
  return 'mismatch';
}

function matchNoteFor(matchStatus) {
  if (matchStatus === 'match') return NEUTRAL_MATCH_NOTE;
  if (matchStatus === 'partial') return NEUTRAL_PARTIAL_NOTE;
  if (matchStatus === 'mismatch') return NEUTRAL_MISMATCH_NOTE;
  return 'Nama rekening tersedia sebagai informasi netral. Tetap pastikan kesesuaiannya dengan pihak tujuan sebelum transfer.';
}

function readAdapterConfig(env = process.env) {
  const provider = String(env.ACCOUNT_VALIDATION_PROVIDER || '').trim();
  const apiKey = String(env.ACCOUNT_VALIDATION_API_KEY || '').trim();
  const apiUrl = String(
    env.ACCOUNT_VALIDATION_API_URL || 'https://use.api.co.id/validation/indonesia-bank-account'
  ).trim();
  const rawTimeout = Number(env.ACCOUNT_VALIDATION_TIMEOUT_MS);
  const timeoutMs = Number.isInteger(rawTimeout) && rawTimeout > 0 && rawTimeout <= 15000 ? rawTimeout : 4000;
  return {
    provider,
    apiKey,
    apiUrl,
    timeoutMs,
    configured: Boolean(provider && apiKey),
  };
}

class AccountValidationService {
  /**
   * Check account holder name (if configured) and compare neutrally with sellerName.
   * Accepts optional DI overrides (`env`, `fetchImpl`) for 100% offline mocked tests.
   */
  static async validateAndCompare({
    bankCode,
    accountNumber,
    lookupHash,
    sellerName = null,
    env = process.env,
    fetchImpl = null,
  } = {}) {
    const config = readAdapterConfig(env);
    if (!config.configured) {
      return {
        status: 'not_configured',
        configured: false,
        provider: null,
        accountHolderName: null,
        nameValidated: false,
        accountNameMatch: null,
        cached: false,
        neutralNote: NEUTRAL_NOT_CONFIGURED_NOTE,
      };
    }

    if (!bankCode || !accountNumber || !lookupHash) {
      return {
        status: 'skipped',
        configured: true,
        provider: config.provider,
        accountHolderName: null,
        nameValidated: false,
        accountNameMatch: null,
        cached: false,
        neutralNote: NEUTRAL_UNAVAILABLE_NOTE,
      };
    }

    const cacheKey = `account_validation_v114:${lookupHash}`;
    let holderName = null;
    let nameValidated = false;
    let cached = false;
    let resolvedProvider = config.provider;

    // 1. Memory cache check
    try {
      const memHit = await CacheProvider.get(cacheKey);
      if (memHit && typeof memHit === 'object') {
        holderName = memHit.accountHolderName || null;
        nameValidated = Boolean(memHit.nameValidated);
        resolvedProvider = memHit.providerId || config.provider;
        cached = true;
      }
    } catch {
      // Ignore cache read failure
    }

    // 2. Persistent SQLite cache check (HMAC-keyed lookup_key)
    if (!cached) {
      try {
        const dbHit = await bankValidationCacheRepo.get(lookupHash);
        if (dbHit) {
          holderName = dbHit.accountHolderName || null;
          nameValidated = Boolean(dbHit.nameValidated);
          resolvedProvider = dbHit.providerId || config.provider;
          cached = true;
          await CacheProvider.set(cacheKey, {
            accountHolderName: holderName,
            nameValidated,
            providerId: resolvedProvider,
          }, 300).catch(() => {});
        }
      } catch {
        // Ignore DB cache failure
      }
    }

    // 3. Call configured provider adapter if not cached
    if (!cached) {
      const doFetch = fetchImpl || global.fetch;
      if (typeof doFetch !== 'function') {
        return {
          status: 'unavailable',
          configured: true,
          provider: config.provider,
          accountHolderName: null,
          nameValidated: false,
          accountNameMatch: null,
          cached: false,
          neutralNote: NEUTRAL_UNAVAILABLE_NOTE,
        };
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), config.timeoutMs);
      timer.unref?.();

      try {
        const url = new URL(config.apiUrl);
        url.searchParams.set('bank_code', String(bankCode).toLowerCase());
        url.searchParams.set('account_number', String(accountNumber));

        const res = await doFetch(url.toString(), {
          method: 'GET',
          redirect: 'error',
          headers: {
            'x-api-co-id': config.apiKey,
            Authorization: `Bearer ${config.apiKey}`,
            Accept: 'application/json',
          },
          signal: controller.signal,
        });

        if (!res || !res.ok) {
          return {
            status: 'unavailable',
            configured: true,
            provider: config.provider,
            accountHolderName: null,
            nameValidated: false,
            accountNameMatch: null,
            cached: false,
            neutralNote: NEUTRAL_UNAVAILABLE_NOTE,
          };
        }

        const payload = await res.json();
        const data = payload?.data || payload || {};
        const candidateName = data.account_name || data.accountHolderName || data.name || null;
        const isValid = Boolean(
          candidateName && payload?.is_success !== false && data.status !== 'invalid'
        );

        holderName = isValid ? String(candidateName).trim().slice(0, 120) : null;
        nameValidated = isValid;

        const ttl = nameValidated ? VALIDATED_TTL_SECONDS : UNVALIDATED_TTL_SECONDS;
        await CacheProvider.set(
          cacheKey,
          { accountHolderName: holderName, nameValidated, providerId: config.provider },
          ttl
        ).catch(() => {});
        await bankValidationCacheRepo
          .set({
            lookupKey: lookupHash,
            bankCode: String(bankCode).toUpperCase(),
            accountHolderName: holderName,
            nameValidated,
            providerId: config.provider,
            ttlSeconds: ttl,
          })
          .catch(() => {});
      } catch {
        return {
          status: 'unavailable',
          configured: true,
          provider: config.provider,
          accountHolderName: null,
          nameValidated: false,
          accountNameMatch: null,
          cached: false,
          neutralNote: NEUTRAL_UNAVAILABLE_NOTE,
        };
      } finally {
        clearTimeout(timer);
      }
    }

    const accountNameMatch = nameValidated && sellerName ? compareAccountNames(sellerName, holderName) : null;
    const status = nameValidated ? (accountNameMatch || 'validated') : 'not_found';

    return {
      status,
      configured: true,
      provider: resolvedProvider,
      accountHolderName: holderName,
      nameValidated,
      accountNameMatch,
      cached,
      neutralNote: nameValidated
        ? matchNoteFor(accountNameMatch)
        : 'Nama pemilik rekening belum dapat dikonfirmasi dari provider. Periksa langsung di aplikasi bank Anda sebelum transfer.',
    };
  }
}

AccountValidationService.compareAccountNames = compareAccountNames;
AccountValidationService.readAdapterConfig = readAdapterConfig;

module.exports = AccountValidationService;
