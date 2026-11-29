// services/merchantService.js
/**
 * MerchantService — Verified Merchant Trust-Badge Profile Lookup
 *
 * Returns masked official phone/bank channels + live clean/risk status.
 */

const { merchantRepo, entityRepo } = require('../repositories');
const EntityNormalizer = require('../utils/entityNormalizer');
const { scoreToRiskLabel } = require('../utils/riskLabels');
const { ValidationError, NotFoundError } = require('../utils/errors');

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function boundedText(value, field, max, min = 1) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (trimmed.length < min || trimmed.length > max) {
    throw new ValidationError(`Field ${field} tidak valid`, 'INVALID_MERCHANT_FIELD');
  }
  return trimmed;
}

class MerchantService {
  /**
   * Retrieve a verified merchant Trust-Badge profile by slug.
   */
  static async getMerchantBySlug(slug) {
    if (!slug || typeof slug !== 'string') {
      throw new ValidationError('Slug merchant wajib diisi', 'INVALID_SLUG');
    }

    const normalizedSlug = slug.trim().toLowerCase();
    if (!SLUG_REGEX.test(normalizedSlug) || normalizedSlug.length > 100) {
      throw new ValidationError(
        'Format slug merchant tidak valid (gunakan huruf kecil, angka, dan tanda hubung)',
        'INVALID_SLUG'
      );
    }

    const merchant = await merchantRepo.findBySlug(normalizedSlug);
    if (!merchant) {
      throw new NotFoundError(`Merchant "${normalizedSlug}" tidak ditemukan`, 'MERCHANT_NOT_FOUND');
    }

    // Verify official channels against live entity risk table
    let channelRiskScore = 0;
    if (merchant.officialPhoneHash) {
      const phoneEntity = await entityRepo.findByLookupHash(merchant.officialPhoneHash).catch(() => null);
      if (phoneEntity && phoneEntity.riskScore > channelRiskScore) {
        channelRiskScore = phoneEntity.riskScore;
      }
    }
    if (merchant.officialAccountHash) {
      const bankEntity = await entityRepo.findByLookupHash(merchant.officialAccountHash).catch(() => null);
      if (bankEntity && bankEntity.riskScore > channelRiskScore) {
        channelRiskScore = bankEntity.riskScore;
      }
    }

    const liveStatus = channelRiskScore === 0 ? merchant.status || 'CLEAN' : 'UNDER_REVIEW';

    return {
      slug: merchant.slug,
      name: merchant.name,
      category: merchant.category,
      city: merchant.city,
      verificationLevel: merchant.verificationLevel,
      verified: true,
      trustBadge: merchant.trustBadge,
      status: liveStatus,
      officialChannels: {
        phoneMasked: merchant.officialPhoneMasked,
        bankCode: merchant.officialBankCode,
        accountMasked: merchant.officialAccountMasked,
      },
      risk: {
        score: channelRiskScore,
        label: scoreToRiskLabel(channelRiskScore),
      },
      verifiedAt: merchant.verifiedAt,
      dataFreshness: new Date().toISOString(),
    };
  }

  /**
   * Register or update a verified merchant using EntityNormalizer (masks & hashes PII).
   */
  static async registerVerifiedMerchant({
    slug,
    name,
    category = 'General',
    officialPhone = null,
    officialBankCode = null,
    officialAccountNumber = null,
    trustBadge = 'VERIFIED_MERCHANT',
  }) {
    return merchantRepo.upsert(this.normalizeMerchant({
      slug, name, category, officialPhone, officialBankCode, officialAccountNumber, trustBadge,
    }));
  }

  static async upsertPilotMerchant({
    slug, businessName, category, city, officialPhone, officialBankCode, officialBankAccount, verificationLevel,
  }) {
    const fields = this.normalizeMerchant({
      slug,
      name: businessName,
      category: boundedText(category, 'category', 64),
      city: boundedText(city, 'city', 128),
      verificationLevel: boundedText(verificationLevel, 'verificationLevel', 64),
      officialPhone: boundedText(officialPhone, 'officialPhone', 64),
      officialBankCode: boundedText(officialBankCode, 'officialBankCode', 32),
      officialAccountNumber: boundedText(officialBankAccount, 'officialBankAccount', 64),
    });
    const { created, merchant } = await merchantRepo.upsertWithOutcome(fields);
    return {
      created,
      merchant: {
        id: merchant.id,
        slug: merchant.slug,
        businessName: merchant.name,
        category: merchant.category,
        city: merchant.city,
        verificationLevel: merchant.verificationLevel,
        trustBadge: merchant.trustBadge,
        officialPhoneMasked: merchant.officialPhoneMasked,
        officialBankCode: merchant.officialBankCode,
        officialBankAccountMasked: merchant.officialAccountMasked,
        verifiedAt: merchant.verifiedAt,
      },
    };
  }

  static normalizeMerchant({
    slug, name, category, city, verificationLevel, officialPhone, officialBankCode,
    officialAccountNumber, trustBadge = 'VERIFIED_MERCHANT',
  }) {
    if (typeof slug !== 'string' || slug.trim().length > 100 || !SLUG_REGEX.test(slug.trim().toLowerCase())) {
      throw new ValidationError('Format slug merchant tidak valid', 'INVALID_SLUG');
    }
    if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 255) {
      throw new ValidationError('Nama merchant wajib diisi', 'INVALID_MERCHANT_NAME');
    }

    let officialPhoneMasked = null;
    let officialPhoneHash = null;
    if (officialPhone) {
      const normPhone = EntityNormalizer.normalizePhone(officialPhone);
      officialPhoneMasked = normPhone.maskedDisplay;
      officialPhoneHash = normPhone.lookupHash;
    }

    let officialBank = null;
    let officialAccountMasked = null;
    let officialAccountHash = null;
    if (officialAccountNumber) {
      const normBank = EntityNormalizer.normalizeBankAccount(officialAccountNumber, officialBankCode);
      officialBank = normBank.bankCode;
      officialAccountMasked = normBank.maskedDisplay;
      officialAccountHash = normBank.lookupHash;
    }

    return {
      slug: slug.trim().toLowerCase(),
      name: name.trim(),
      category,
      city,
      verificationLevel,
      officialPhoneMasked,
      officialPhoneHash,
      officialBankCode: officialBank,
      officialAccountMasked,
      officialAccountHash,
      trustBadge,
      status: 'CLEAN',
    };
  }
}

module.exports = MerchantService;
