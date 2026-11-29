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
    if (!slug || !SLUG_REGEX.test(String(slug).trim().toLowerCase())) {
      throw new ValidationError('Format slug merchant tidak valid', 'INVALID_SLUG');
    }
    if (!name || typeof name !== 'string' || name.trim().length < 2) {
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

    return merchantRepo.upsert({
      slug: slug.trim().toLowerCase(),
      name: name.trim(),
      category,
      officialPhoneMasked,
      officialPhoneHash,
      officialBankCode: officialBank,
      officialAccountMasked,
      officialAccountHash,
      trustBadge,
      status: 'CLEAN',
    });
  }
}

module.exports = MerchantService;
