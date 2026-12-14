'use strict';

/**
 * SocialTextExtractor — Strict Indonesian Public X Signal Extractor (Anti-Defamation & UU PDP).
 *
 * Extracts ONLY:
 *  - Indonesian mobile numbers (08... / +628..., 10-13 digits)
 *  - Bank / E-Wallet accounts (8-16 digits) strictly adjacent to a recognized bank from
 *    the 104 BI-FAST bank directory or major BI-licensed e-wallets.
 *
 * Strictly rejects:
 *  - Posts without strong Indonesian scam-warning keywords
 *  - News, educational, official CS, or promo contexts
 *  - Rupiah amounts (Rp 500.000), dates (2026-12-05), shipping tracking/resi numbers
 *  - Whitelisted official regulator / e-wallet / bank CS contact numbers
 */
const crypto = require('node:crypto');
const bankSeed = require('../seeds/indonesia_banks.json');
const ewalletSeed = require('../seeds/bi_legal_ewallet_pjp.json');
const { resolveBankAlias } = require('./bankDirectory');
const EntityNormalizer = require('./entityNormalizer');

const STRONG_SCAM_CONTEXT_REGEX =
  /\b(?:penipu|penipuan|penipuannya|nipu|ketipu|tertipu|scam|scammer|ditipu|tipu[\s-]?tipu|pelaku\s+penipuan|modus\s+penipuan|blokir\s+rek(?:ening)?|lapor\s+rek(?:ening)?|waspada\s+(?:penipuan|scam|rek(?:ening)?|nomor|no\.?\s*hp|wa)|hati[\s-]?hati\s+(?:penipuan|scam|rek(?:ening)?|nomor|no\.?\s*hp|wa|sama\s+rek(?:ening)?))\b/i;

const EXCLUDED_CONTEXT_REGEX =
  /\b(?:siaran\s+pers|kontak\s+ojk\s+157|call\s+center\s+resmi|layanan\s+resmi\s+bank|edukasi\s+literasi\s+keuangan|tips\s+aman\s+bertransaksi|berita\s+terkini|artikel\s+lengkap|customer\s+service\s+resmi)\b/i;

const NON_ACCOUNT_PREFIX_REGEX =
  /(?:\b(?:rp\.?|idr|nominal|harga|total|rugi|kerugian|sebesar|resi|awb|jne|jnt|j&t|spx|sicepat|anteraja|pos|invoice|order|pesanan|trx|id\s*transaksi|tanggal|tgl)\s*[:#-]?\s*)$/i;

const OFFICIAL_EXCLUDED_PHONES = new Set([
  '+6281157157157', // OJK Kontak 157 WA
  '+6281511500793', // AstraPay official WA
  '+6289530256764', // KasPro official WA
]);

// Collect official CS phone numbers dynamically from BI e-wallet seed to block false positives
for (const item of ewalletSeed.items || []) {
  for (const cs of item.official_cs || []) {
    const matches = String(cs).match(/(?:\+62|62|0)8[1-9][0-9\-\s]{7,13}/g) || [];
    for (const m of matches) {
      try {
        OFFICIAL_EXCLUDED_PHONES.add(EntityNormalizer.normalizePhone(m).canonical);
      } catch {
        // Ignore non-mobile numbers like 1500xxx
      }
    }
  }
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildBankAliasPattern() {
  const aliases = new Set([
    'BCA', 'BRI', 'BNI', 'MANDIRI', 'BSI', 'BTN', 'CIMB', 'CIMB NIAGA',
    'PERMATA', 'DANAMON', 'SEABANK', 'BANK JAGO', 'JAGO', 'NEO', 'NEOBANK',
    'BLU', 'OCBC', 'OCBC NISP', 'PANIN', 'MEGA', 'BJB', 'BANK BJB',
    'BANK JATENG', 'BANK JATIM', 'BANK SUMUT', 'BPD BALI', 'ALLO BANK',
    'SUPERBANK', 'BANK RAYA', 'KROM', 'BANK SAQU', 'BANK ALADIN', 'JENIUS',
    'BTPN', 'SMBC', 'DANA', 'OVO', 'GOPAY', 'GO-PAY', 'SHOPEEPAY', 'SPAY', 'LINKAJA', 'ISAKU',
  ]);

  for (const item of bankSeed.items || []) {
    if (item.bank_abbreviation && item.bank_abbreviation.length >= 2) aliases.add(item.bank_abbreviation);
    if (item.bank_bic && item.bank_bic.length === 8) aliases.add(item.bank_bic);
    if (item.name) {
      const cleaned = item.name.replace(/[,\s]+TBK\.?$/i, '').replace(/^PT\.?\s*/i, '').trim();
      if (cleaned.length >= 3 && cleaned.length <= 36) aliases.add(cleaned);
    }
    for (const al of item.aliases || []) {
      if (al && al.length >= 3) aliases.add(al);
    }
  }

  // Sort longest-first so "CIMB NIAGA" / "BANK MANDIRI" matches before shorter tokens
  const sorted = [...aliases]
    .map((a) => a.trim())
    .filter((a) => a.length >= 3)
    .sort((a, b) => b.length - a.length);

  return new RegExp(
    `\\b(?:bank\\s+)?(${sorted.map(escapeRegex).join('|')})\\b(?:\\s*(?:no\\.?\\s*rek(?:ening)?|norek|rek(?:ening)?|va|virtual\\s*account|a\\/?n[^\\d\\n]{0,28})?\\s*[:\\-–]?\\s*)(\\d[\\d\\s\\-]{6,20}\\d)(?!\\d)`,
    'gi'
  );
}

const BANK_ACCOUNT_EXTRACT_REGEX = buildBankAliasPattern();
const PHONE_EXTRACT_REGEX = /(?:^|[^\dA-Za-z])((?:\+62|62|0)8[1-9][0-9\-\s]{7,13})(?!\d)/g;
const DATE_LIKE_REGEX = /^(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/;

function classifyScamHint(text) {
  const lower = String(text || '').toLowerCase();
  if (/\b(?:olshop|belanja|barang|tiket|konser|cod|dp|pre[\s-]?order|po\b|jual|beli|marketplace|shopee|tokopedia|carousell|jastip)\b/.test(lower)) {
    return 'penipuan_belanja';
  }
  if (/\b(?:investasi|trading|saham|kripto|crypto|profit|titip\s+dana|forex|robot\s+trading|cuan)\b/.test(lower)) {
    return 'investasi';
  }
  if (/\b(?:pinjol|pinjaman|tenor|cair|gagal\s+bayar|galbay|dc\s+pinjol)\b/.test(lower)) {
    return 'pinjol';
  }
  return 'lainnya';
}

function hashAuthorId(rawAuthorId) {
  const clean = String(rawAuthorId || '').trim();
  if (!clean) return null;
  if (/^[a-f0-9]{64}$/i.test(clean)) return clean.toLowerCase();
  return crypto.createHash('sha256').update(`x_author:${clean}`).digest('hex');
}

function isOfficialExcludedPhone(canonicalPhone) {
  return OFFICIAL_EXCLUDED_PHONES.has(canonicalPhone);
}

/**
 * Extract normalized candidate phone & bank account signals from a single public post text.
 * Returns [] if post lacks strong scam context or matches excluded news/official contexts.
 * Raw tweet text is NEVER included in the returned objects.
 */
function extractSocialSignalsFromText(rawText, { authorId = null, seenAt = null } = {}) {
  const text = String(rawText || '').trim();
  if (!text || text.length < 15) return [];
  if (!STRONG_SCAM_CONTEXT_REGEX.test(text)) return [];
  if (EXCLUDED_CONTEXT_REGEX.test(text)) return [];

  const scamHint = classifyScamHint(text);
  const authorHash = authorId ? hashAuthorId(authorId) : null;
  const isoSeenAt = seenAt || new Date().toISOString();
  const results = [];
  const seenKeys = new Set();

  // 1. Extract bank + account pairs (8-16 digits strictly adjacent to a recognized BI-FAST bank / e-wallet)
  BANK_ACCOUNT_EXTRACT_REGEX.lastIndex = 0;
  let match;
  while ((match = BANK_ACCOUNT_EXTRACT_REGEX.exec(text)) !== null) {
    const matchIndex = match.index;
    const rawBank = match[1];
    const rawNumber = match[2];

    // Guard against currency / resi / date context directly before the digits
    const numberStartOffset = match[0].lastIndexOf(rawNumber);
    const beforeNumber = text.slice(Math.max(0, matchIndex + numberStartOffset - 24), matchIndex + numberStartOffset);
    if (NON_ACCOUNT_PREFIX_REGEX.test(beforeNumber)) continue;

    // Reject dot-formatted currency like "500.000" (rawNumber only allows spaces/dashes, not dots, plus verify length)
    const digits = rawNumber.replace(/[^\d]/g, '');
    if (digits.length < 8 || digits.length > 16) continue;
    if (DATE_LIKE_REGEX.test(digits)) continue;
    if (/^0+$/.test(digits) || /^(\d)\1{7,}$/.test(digits)) continue;

    // Resolve canonical bank code via BI-FAST bankDirectory or EntityNormalizer aliases
    let canonicalBank;
    try {
      const stripped = rawBank.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
      canonicalBank = resolveBankAlias(stripped) || EntityNormalizer.normalizeBankCode(rawBank);
    } catch {
      continue;
    }

    const dedupKey = `bank_account:${canonicalBank}:${digits}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    results.push({
      entity_type: 'bank_account',
      normalized_value: digits,
      bank_code: canonicalBank,
      scam_hint: scamHint,
      seen_at: isoSeenAt,
      ...(authorHash ? { author_hash: authorHash } : {}),
    });
  }

  // 2. Extract Indonesian mobile numbers (08... / +628..., 10-13 digits)
  PHONE_EXTRACT_REGEX.lastIndex = 0;
  while ((match = PHONE_EXTRACT_REGEX.exec(text)) !== null) {
    const rawPhone = match[1];
    const phoneOffset = match.index + match[0].indexOf(rawPhone);
    const beforePhone = text.slice(Math.max(0, phoneOffset - 24), phoneOffset);
    if (NON_ACCOUNT_PREFIX_REGEX.test(beforePhone)) continue;

    try {
      const norm = EntityNormalizer.normalizePhone(rawPhone);
      // Enforce strict Indonesian mobile 10-13 local digits (0 + 9..12 digits => +62 + 9..12 digits => length 12..15)
      const localDigits = `0${norm.canonical.slice(3)}`;
      if (localDigits.length < 10 || localDigits.length > 13) continue;
      if (isOfficialExcludedPhone(norm.canonical)) continue;

      const dedupKey = `phone:${norm.canonical}`;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);

      results.push({
        entity_type: 'phone',
        normalized_value: norm.canonical,
        bank_code: null,
        scam_hint: scamHint,
        seen_at: isoSeenAt,
        ...(authorHash ? { author_hash: authorHash } : {}),
      });
    } catch {
      // Skip invalid phone format
    }
  }

  return results;
}

module.exports = {
  extractSocialSignalsFromText,
  classifyScamHint,
  hashAuthorId,
  isOfficialExcludedPhone,
  STRONG_SCAM_CONTEXT_REGEX,
  EXCLUDED_CONTEXT_REGEX,
};
