// utils/entityNormalizer.js
/**
 * EntityNormalizer — UU PDP Data Minimization & Canonical Entity Identity
 *
 * - Normalizes Indonesian phone numbers (mobile & landline) to +62...
 * - Normalizes Indonesian bank & e-wallet accounts to BANK_CODE:ACCOUNT_NUMBER
 * - Computes deterministic HMAC-SHA256 lookup hashes (fail-fast in production if secret missing)
 * - Generates masked displays (e.g. "+62812****6789", "BCA ****7890")
 * - Redacts raw PII for safe structured logging
 */

const crypto = require('crypto');
const { ValidationError } = require('./errors');
const { resolveBankAlias } = require('./bankDirectory');

const DEV_FALLBACK_HMAC_SECRET = 'selidiki-dev-test-hmac-secret-do-not-use-in-prod';

const BANK_CODE_ALIASES = Object.freeze({
  BANKBCA: 'BCA',
  BANKBRI: 'BRI',
  BANKBNI: 'BNI',
  BANKMANDIRI: 'MANDIRI',
  BANKBSI: 'BSI',
  BANKBTN: 'BTN',
  BANKJAGO: 'JAGO',
  BANKNEO: 'NEO',
  NEOBANK: 'NEO',
  NEOCOMMERCE: 'NEO',
  BANKBLU: 'BLU',
  BLUBCA: 'BLU',
  CIMBNIAGA: 'CIMB',
  BANKCIMB: 'CIMB',
  BANKPERMATA: 'PERMATA',
  BANKDANAMON: 'DANAMON',
  BANKMEGA: 'MEGA',
  BANKOCBC: 'OCBC',
  OCBCNISP: 'OCBC',
  BANKPANIN: 'PANIN',
  SEABANKINDONESIA: 'SEABANK',
  GOPAY: 'GOPAY',
  GOJEK: 'GOPAY',
  SHOPEEPAY: 'SHOPEEPAY',
  SPAY: 'SHOPEEPAY',
  LINKAJA: 'LINKAJA',
  DANA: 'DANA',
  OVO: 'OVO',
  ISAKU: 'ISAKU',
  SAKU: 'SAKU',
});

/**
 * Retrieve HMAC secret from environment.
 * Fails fast in production if ENTITY_HMAC_SECRET is not set.
 * @returns {string}
 */
function getHmacSecret() {
  const secret = process.env.ENTITY_HMAC_SECRET;
  if (!secret || secret.trim().length === 0) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('FATAL: ENTITY_HMAC_SECRET environment variable must be configured in production');
    }
    return DEV_FALLBACK_HMAC_SECRET;
  }
  return secret;
}

/**
 * Generate a deterministic HMAC-SHA256 hex digest for a canonical identifier.
 * @param {string} canonicalIdentifier
 * @returns {string} 64-char hex HMAC-SHA256
 */
function computeLookupHash(canonicalIdentifier) {
  if (typeof canonicalIdentifier !== 'string' || canonicalIdentifier.trim().length === 0) {
    throw new ValidationError('Identifier kanonik tidak boleh kosong', 'INVALID_IDENTIFIER');
  }
  const secret = getHmacSecret();
  return crypto.createHmac('sha256', secret).update(canonicalIdentifier).digest('hex');
}

/**
 * Compute HMAC-SHA256 hash for generic identifiers (reporter IDs, claimant contacts, text hashes).
 * @param {string} namespace
 * @param {string} rawValue
 * @returns {string}
 */
function computeScopedHash(namespace, rawValue) {
  const value = String(rawValue ?? '').trim();
  if (!value) {
    throw new ValidationError(`Nilai ${namespace} tidak boleh kosong`, 'INVALID_HASH_INPUT');
  }
  return computeLookupHash(`${namespace}:${value}`);
}

/**
 * Mask a canonical Indonesian phone number (+628123456789 -> +62812****6789).
 * @param {string} canonicalPhone
 * @returns {string}
 */
function maskPhone(canonicalPhone) {
  if (!canonicalPhone || canonicalPhone.length <= 7) {
    return '+62****';
  }
  const prefix = canonicalPhone.slice(0, 6); // e.g. "+62812"
  const suffix = canonicalPhone.slice(-4);   // e.g. "6789"
  return `${prefix}****${suffix}`;
}

/**
 * Mask a bank/e-wallet account (BCA, 1234567890 -> "BCA ****7890").
 * @param {string} bankCode
 * @param {string} accountNumber
 * @returns {string}
 */
function maskBankAccount(bankCode, accountNumber) {
  const last4 = accountNumber.slice(-4);
  return `${bankCode} ****${last4}`;
}

/**
 * Normalize and validate an Indonesian phone number (mobile or landline) to +62...
 * @param {string} rawInput
 * @returns {{ type: 'PHONE', canonical: string, bankCode: null, lookupHash: string, maskedDisplay: string }}
 */
function normalizePhone(rawInput) {
  if (typeof rawInput !== 'string' || rawInput.trim().length === 0) {
    throw new ValidationError('Nomor telepon wajib berupa string yang tidak kosong', 'INVALID_PHONE');
  }

  // Strip spaces, dashes, dots, and parentheses
  const stripped = rawInput.trim().replace(/[\s\-\.\(\)]/g, '');

  // Only an optional leading '+' followed by ASCII digits is permitted
  if (!/^\+?\d+$/.test(stripped)) {
    throw new ValidationError('Format nomor telepon mengandung karakter tidak valid', 'INVALID_PHONE');
  }

  let nationalNumber;
  if (stripped.startsWith('+62')) {
    nationalNumber = stripped.slice(3);
  } else if (stripped.startsWith('62')) {
    nationalNumber = stripped.slice(2);
  } else if (stripped.startsWith('0')) {
    nationalNumber = stripped.slice(1);
  } else {
    throw new ValidationError(
      'Nomor telepon Indonesia harus diawali dengan 0, 62, atau +62',
      'INVALID_PHONE'
    );
  }

  // After stripping country/trunk prefix, first digit must be 1-9 (reject +620... or 00...)
  if (!nationalNumber || nationalNumber.startsWith('0')) {
    throw new ValidationError('Format nomor telepon Indonesia tidak valid', 'INVALID_PHONE');
  }

  const isMobile = nationalNumber.startsWith('8');
  const isLandline = /^[2-79]/.test(nationalNumber);

  if (isMobile) {
    // Indonesian mobile: 08xx -> 9 to 14 national digits => 8 to 13 digits after +62
    if (nationalNumber.length < 8 || nationalNumber.length > 13) {
      throw new ValidationError(
        'Panjang nomor HP Indonesia tidak valid (harus 9-14 digit termasuk 0)',
        'INVALID_PHONE'
      );
    }
  } else if (isLandline) {
    // Indonesian landline: e.g. 021-1234567 (9 national digits -> 8 after +62), range 7-11 digits after +62
    if (nationalNumber.length < 7 || nationalNumber.length > 11) {
      throw new ValidationError(
        'Panjang nomor telepon rumah/kantor Indonesia tidak valid',
        'INVALID_PHONE'
      );
    }
  } else {
    throw new ValidationError('Prefiks nomor telepon Indonesia tidak valid', 'INVALID_PHONE');
  }

  const canonical = `+62${nationalNumber}`;
  const lookupHash = computeLookupHash(canonical);
  const maskedDisplay = maskPhone(canonical);

  return {
    type: 'PHONE',
    canonical,
    bankCode: null,
    lookupHash,
    maskedDisplay,
  };
}

/**
 * Resolve canonical uppercase bank/e-wallet code.
 * @param {string} rawCode
 * @returns {string}
 */
function normalizeBankCode(rawCode) {
  if (typeof rawCode !== 'string' || rawCode.trim().length === 0) {
    throw new ValidationError('Kode bank atau e-wallet wajib diisi', 'INVALID_BANK_CODE');
  }
  const stripped = rawCode.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const directoryCode = resolveBankAlias(stripped);
  if (directoryCode === null) throw new ValidationError('Nama bank ambigu; gunakan kode atau BIC.', 'INVALID_BANK_CODE');
  const resolved = Object.hasOwn(BANK_CODE_ALIASES, stripped) ? BANK_CODE_ALIASES[stripped] : directoryCode || stripped;

  if (!/^[A-Z][A-Z0-9]{1,19}$/.test(resolved)) {
    throw new ValidationError(
      'Kode bank atau e-wallet tidak valid (harus 2-20 karakter alfanumerik diawali huruf)',
      'INVALID_BANK_CODE'
    );
  }
  return resolved;
}

/**
 * Normalize and validate an Indonesian bank or e-wallet account to BANK_CODE:ACCOUNT_NUMBER.
 * Accepts either (value, bankCode) or combined format ("BCA:1234-5678-90", "bca 1234567890", "DANA-08123456789").
 * @param {string} rawValue
 * @param {string|null} [explicitBankCode=null]
 * @returns {{ type: 'BANK_ACCOUNT', canonical: string, bankCode: string, accountNumber: string, lookupHash: string, maskedDisplay: string }}
 */
function normalizeBankAccount(rawValue, explicitBankCode = null) {
  if (typeof rawValue !== 'string' || rawValue.trim().length === 0) {
    throw new ValidationError('Nomor rekening atau akun e-wallet wajib diisi', 'INVALID_BANK_ACCOUNT');
  }

  const trimmed = rawValue.trim();
  let rawBank = explicitBankCode ? String(explicitBankCode).trim() : null;
  let rawAccount = trimmed;

  if (trimmed.includes(':')) {
    const colonIdx = trimmed.indexOf(':');
    const prefixPart = trimmed.slice(0, colonIdx).trim();
    const restPart = trimmed.slice(colonIdx + 1).trim();
    if (!rawBank) {
      rawBank = prefixPart;
    } else if (prefixPart) {
      // Ensure explicit bankCode and embedded prefix don't conflict
      const normExplicit = normalizeBankCode(rawBank);
      const normPrefix = normalizeBankCode(prefixPart);
      if (normExplicit !== normPrefix) {
        throw new ValidationError(
          `Kode bank tidak konsisten antara bankCode (${normExplicit}) dan value (${normPrefix})`,
          'INVALID_BANK_ACCOUNT'
        );
      }
    }
    rawAccount = restPart;
  } else if (!rawBank) {
    // Support "BCA 1234-5678-90", "DANA-08123456789", "Bank BCA 1234567890", or "BCA1234567890"
    const sepMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9\s_]{1,24}?)[\s\-_]+([0-9\s\-\.\(\)]+)$/);
    const compactMatch = !sepMatch ? trimmed.match(/^([a-zA-Z]{2,20})(\d+)$/) : null;

    if (sepMatch) {
      rawBank = sepMatch[1];
      rawAccount = sepMatch[2];
    } else if (compactMatch) {
      rawBank = compactMatch[1];
      rawAccount = compactMatch[2];
    } else {
      throw new ValidationError(
        'Format rekening harus menyertakan kode bank/e-wallet (contoh: BCA:1234567890 atau parameter bankCode)',
        'INVALID_BANK_ACCOUNT'
      );
    }
  }

  const bankCode = normalizeBankCode(rawBank);

  // Strip separators (spaces, dashes, dots, parentheses) from account number and verify strictly digits
  const strippedAccount = rawAccount.replace(/[\s\-\.\(\)_]/g, '');
  if (!/^\d+$/.test(strippedAccount)) {
    throw new ValidationError(
      'Nomor rekening/e-wallet hanya boleh berisi angka',
      'INVALID_BANK_ACCOUNT'
    );
  }

  if (strippedAccount.length < 6 || strippedAccount.length > 20) {
    throw new ValidationError(
      'Panjang nomor rekening/e-wallet tidak valid (harus 6-20 digit)',
      'INVALID_BANK_ACCOUNT'
    );
  }

  const canonical = `${bankCode}:${strippedAccount}`;
  const lookupHash = computeLookupHash(canonical);
  const maskedDisplay = maskBankAccount(bankCode, strippedAccount);

  return {
    type: 'BANK_ACCOUNT',
    canonical,
    bankCode,
    accountNumber: strippedAccount,
    lookupHash,
    maskedDisplay,
  };
}

/**
 * Normalize a public URL, hostname, or IPv4 indicator for threat-intel indexing and lookup.
 * Strips fragments, lowercases host, trims trailing slash, and returns canonical domain + display.
 * @param {string} rawInput
 * @returns {{ type: 'URL_DOMAIN', canonical: string, domain: string, path: string, bankCode: null, lookupHash: string, maskedDisplay: string }}
 */
function normalizeUrlOrDomain(rawInput) {
  if (typeof rawInput !== 'string' || rawInput.trim().length === 0) {
    throw new ValidationError('URL atau domain tidak boleh kosong', 'INVALID_URL_DOMAIN');
  }

  let cleaned = rawInput.trim();
  // Strip common defanging markers ([.] / hxxp)
  cleaned = cleaned
    .replace(/^hxxps?:\/\//i, (m) => m.replace(/^hxxp/i, 'http'))
    .replace(/\[\.\]/g, '.')
    .replace(/\(\.\)/g, '.');

  // Strip adblock-style prefixes/suffixes if present (e.g. ||example.com^ or ||example.com/path^)
  cleaned = cleaned.replace(/^\|\|/, '').replace(/\^.*$/, '').trim();

  // Reject spaces or control characters
  if (/[\s\u0000-\u001F\u007F]/.test(cleaned) || cleaned.length > 2048) {
    throw new ValidationError('Format URL atau domain tidak valid', 'INVALID_URL_DOMAIN');
  }

  const withScheme = /^https?:\/\//i.test(cleaned) ? cleaned : `http://${cleaned}`;
  let parsed;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new ValidationError('Format URL atau domain tidak valid', 'INVALID_URL_DOMAIN');
  }

  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  const isIpv4 = /^(?:\d{1,3}\.){3}\d{1,3}$/.test(host);
  const isDomain = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(host);
  if (!isIpv4 && !isDomain) {
    throw new ValidationError('Hostname atau domain tidak valid', 'INVALID_URL_DOMAIN');
  }

  const rawPath = (parsed.pathname || '').replace(/\/+$/, '');
  const safePath = rawPath && rawPath !== '/' ? rawPath.slice(0, 180) : '';
  const canonical = safePath ? `${host}${safePath}` : host;
  const lookupHash = computeLookupHash(`URL_DOMAIN:${canonical}`);
  const maskedDisplay = canonical.length > 120 ? `${canonical.slice(0, 117)}...` : canonical;

  return {
    type: 'URL_DOMAIN',
    canonical,
    domain: host,
    path: safePath,
    bankCode: null,
    lookupHash,
    maskedDisplay,
  };
}

/**
 * Normalize a public entity / app / financial institution name for OJK Satgas PASTI matching.
 * Lowercases, strips punctuation noise, collapses spaces, keeps Indonesian alphanumeric words.
 * @param {string} rawInput
 * @returns {{ type: 'ILLEGAL_ENTITY', canonical: string, normalizedName: string, displayName: string, bankCode: null, lookupHash: string, maskedDisplay: string }}
 */
function normalizeEntityName(rawInput) {
  if (typeof rawInput !== 'string' || rawInput.trim().length === 0) {
    throw new ValidationError('Nama entitas tidak boleh kosong', 'INVALID_ENTITY_NAME');
  }

  const displayName = rawInput.trim().replace(/\s+/g, ' ').slice(0, 160);
  const normalizedName = displayName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');

  if (normalizedName.length < 2) {
    throw new ValidationError('Nama entitas minimal 2 karakter alfanumerik', 'INVALID_ENTITY_NAME');
  }

  const canonical = `ENTITY:${normalizedName}`;
  const lookupHash = computeLookupHash(canonical);

  return {
    type: 'ILLEGAL_ENTITY',
    canonical,
    normalizedName,
    displayName,
    bankCode: null,
    lookupHash,
    maskedDisplay: displayName,
  };
}

/**
 * Normalize an entity based on its type.
 * @param {{ type?: string, entityType?: string, value: string, bankCode?: string }} params
 */
function normalizeEntity({ type, entityType, value, bankCode } = {}) {
  const rawType = String(type || entityType || '').trim().toUpperCase();

  if (rawType === 'PHONE' || rawType === 'WHATSAPP') {
    return normalizePhone(value);
  }
  if (rawType === 'BANK_ACCOUNT' || rawType === 'ACCOUNT' || rawType === 'EWALLET' || rawType === 'BANK') {
    return normalizeBankAccount(value, bankCode);
  }
  if (rawType === 'URL_DOMAIN' || rawType === 'URL' || rawType === 'DOMAIN') {
    return normalizeUrlOrDomain(value);
  }
  if (rawType === 'ILLEGAL_ENTITY' || rawType === 'ENTITY_NAME') {
    return normalizeEntityName(value);
  }

  throw new ValidationError(
    `Tipe entitas tidak didukung: "${type || entityType || ''}". Gunakan PHONE, BANK_ACCOUNT, URL_DOMAIN, atau ILLEGAL_ENTITY.`,
    'UNSUPPORTED_ENTITY_TYPE'
  );
}

/**
 * Format a safe public directory mask (UU PDP No. 27/2022).
 * PHONE -> "0812-••••-8890", BANK_ACCOUNT -> "BCA •••• 4821", URL_DOMAIN/ILLEGAL_ENTITY -> safe non-PII display.
 */
function formatDirectoryMask(entityType, valueOrMasked, bankCode = null) {
  const type = String(entityType || '').toUpperCase();
  const raw = String(valueOrMasked || '').trim();
  if (type === 'PHONE') {
    const digits = raw.replace(/\D/g, '');
    if (digits.length >= 8) {
      const local = digits.startsWith('62') ? `0${digits.slice(2)}` : digits.startsWith('0') ? digits : `0${digits}`;
      return `${local.slice(0, 4)}-••••-${local.slice(-4)}`;
    }
    const last4 = raw.replace(/[^0-9]/g, '').slice(-4);
    if (raw.startsWith('+62') && last4.length === 4) {
      const prefix = raw.slice(3, 6).replace(/[^0-9]/g, '');
      return `0${prefix || '8xx'}-••••-${last4}`;
    }
    return last4 ? `08xx-••••-${last4}` : '08xx-••••-••••';
  }
  if (type === 'BANK_ACCOUNT') {
    const resolvedBank = String(bankCode || raw.split(/[\s:]+/)[0] || 'BANK').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'BANK';
    const digits = raw.replace(/\D/g, '');
    const last4 = digits.slice(-4);
    return last4 ? `${resolvedBank} •••• ${last4}` : `${resolvedBank} ••••`;
  }
  // URL_DOMAIN / ILLEGAL_ENTITY: defensively strip any accidental 10+ digit phone/account runs
  return raw
    .replace(/(?:\+62|62|0)8\d{7,12}/g, '[tersamar]')
    .replace(/\b\d{10,20}\b/g, '[tersamar]')
    .slice(0, 180);
}

/**
 * Redact raw PII (phone numbers and long account numbers) from log metadata objects.
 * @param {any} input
 * @returns {any}
 */
function redactForLogs(input) {
  if (input === null || input === undefined) return input;
  if (typeof input === 'string') {
    return input
      .replace(/(\+62|62|0)8\d{7,12}/g, '[REDACTED_PHONE]')
      .replace(/\b\d{8,20}\b/g, '[REDACTED_ACCOUNT]');
  }
  if (Array.isArray(input)) {
    return input.map(redactForLogs);
  }
  if (typeof input === 'object') {
    const sensitiveKeys = new Set([
      'phone', 'phonenumber', 'number', 'value', 'account', 'accountnumber',
      'rawvalue', 'canonical', 'claimantcontact', 'contact', 'email', 'password', 'otp', 'token',
    ]);
    const sanitized = {};
    for (const [k, v] of Object.entries(input)) {
      if (sensitiveKeys.has(k.toLowerCase())) {
        sanitized[k] = '[REDACTED]';
      } else {
        sanitized[k] = redactForLogs(v);
      }
    }
    return sanitized;
  }
  return input;
}

module.exports = {
  normalizePhone,
  normalizeBankAccount,
  normalizeBankCode,
  normalizeUrlOrDomain,
  normalizeEntityName,
  normalizeEntity,
  computeLookupHash,
  computeScopedHash,
  maskPhone,
  maskBankAccount,
  formatDirectoryMask,
  redactForLogs,
  getHmacSecret,
};
