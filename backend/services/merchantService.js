// services/merchantService.js
/**
 * MerchantService — Verified Merchant Trust-Badge Profile Lookup
 *
 * Returns masked official phone/bank channels + live clean/risk status.
 */

const { randomBytes } = require('node:crypto');
const { merchantRepo } = require('../repositories');
const VerifiedEntityService = require('./verifiedEntityService');
const EntityNormalizer = require('../utils/entityNormalizer');
const { scoreToRiskLabel } = require('../utils/riskLabels');
const { ValidationError, NotFoundError } = require('../utils/errors');

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const categories = ['non_escrow_seller', 'jastip', 'used_goods', 'warung_agent', 'umkm'];
const plans = new Map([['seller_6m_49k', [6, 49000]], ['seller_12m_99k', [12, 99000]], ['warung_pilot_free', [6, 0]]]);
const statuses = ['PENDING', 'VERIFIED', 'UNDER_REVIEW', 'REVOKED', 'EXPIRED'];
const warning = 'Status verifikasi sedang ditinjau. Periksa kembali kanal resmi sebelum bertransaksi.';

function profileUrl(slug) { return `https://selidiki.id/toko/${slug}`; }

function endsAfterMonths(now, months) {
  const expiry = new Date(now);
  const day = expiry.getUTCDate();
  expiry.setUTCDate(1);
  expiry.setUTCMonth(expiry.getUTCMonth() + months);
  const last = new Date(Date.UTC(expiry.getUTCFullYear(), expiry.getUTCMonth() + 1, 0)).getUTCDate();
  expiry.setUTCDate(Math.min(day, last));
  return expiry.toISOString();
}

function boundedText(value, field, max, min = 1) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (trimmed.length < min || trimmed.length > max) {
    throw new ValidationError(`Field ${field} tidak valid`, 'INVALID_MERCHANT_FIELD');
  }
  return trimmed;
}

class MerchantService {
  static async apply(body) {
    const slug = boundedText(body.slug, 'slug', 64, 3);
    if (!SLUG_REGEX.test(slug) || slug === 'contoh' || !categories.includes(body.category) || !plans.has(body.plan_tier) ||
      (body.plan_tier === 'warung_pilot_free' && body.category !== 'warung_agent') || (body.website != null && body.website !== '')) {
      throw new ValidationError('Pengajuan tidak valid', 'INVALID_APPLICATION');
    }
    const name = boundedText(body.business_name, 'nama usaha', 120, 2);
    const holder = boundedText(body.account_holder_name, 'pemilik rekening', 120, 2);
    const phone = EntityNormalizer.normalizePhone(boundedText(body.phone, 'WhatsApp', 32));
    const bank = await VerifiedEntityService.list({ category: 'bank_id', limit: 250 });
    const selected = bank.items.find(item => item.lookup_code === body.bank_code && item.can_lookup);
    if (!selected) throw new ValidationError('Pilih bank dari direktori', 'INVALID_BANK');
    const account = EntityNormalizer.normalizeBankAccount(boundedText(body.account_number, 'rekening', 32), selected.lookup_code);
    if (!Array.isArray(body.store_links) || body.store_links.length > 5) throw new ValidationError('Tautan lapak tidak valid', 'INVALID_STORE_LINK');
    const links = body.store_links.map(value => {
      try {
        const url = new URL(boundedText(value, 'tautan lapak', 512));
        if (url.protocol === 'https:' && !url.username && !url.password && !url.port && url.pathname !== '/' &&
            ['facebook.com', 'instagram.com', 'carousell.com'].some(host => url.hostname === host || url.hostname.endsWith(`.${host}`))) {
          url.search = ''; url.hash = '';
          return url.href;
        }
      } catch { /* Input is untrusted. */ }
      throw new ValidationError('Gunakan tautan HTTPS lapak Facebook, Instagram, atau Carousell', 'INVALID_STORE_LINK');
    });
    const data = {
      slug, name, category: body.category, plan_tier: body.plan_tier, store_links_json: JSON.stringify(links),
      official_phone_masked: phone.maskedDisplay, official_phone_hash: phone.lookupHash,
      official_bank_code: account.bankCode, bank_name: selected.short_name || selected.name,
      official_account_masked: account.maskedDisplay, official_account_hash: account.lookupHash, account_holder_name: holder,
    };
    let merchant;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        merchant = await merchantRepo.createApplication({ ...data, verification_code: `SLD-${randomBytes(4).toString('hex').toUpperCase()}` });
        break;
      } catch (error) {
        if (attempt === 2 || !String(error.message).includes('UNIQUE constraint failed: merchants.verification_code')) throw error;
      }
    }
    const amount = plans.get(body.plan_tier)[1];
    const adminWa = process.env.SELIDIKI_VERIFY_ADMIN_WA?.trim();
    return {
      slug, status: merchant.status, verification_code: merchant.verificationCode, amount_idr: amount,
      instructions: amount
        ? 'Hubungi admin SELIDIKI melalui kanal resmi untuk memastikan rekening tujuan. Transfer biaya paket dari rekening yang Anda daftarkan, cantumkan kode verifikasi jika tersedia, lalu konfirmasi ke admin. Jangan transfer sebelum mendapat instruksi resmi.'
        : 'Tidak perlu transfer. Hubungi admin SELIDIKI melalui kanal resmi dan sebutkan kode verifikasi untuk konfirmasi Pilot Warung.',
      contact_url: /^628\d{8,11}$/.test(adminWa || '') ? `https://wa.me/${adminWa}?text=${encodeURIComponent(`Konfirmasi verifikasi SELIDIKI ${merchant.verificationCode}`)}` : null,
    };
  }

  static async listApplications({ status, limit }) {
    if (status && !statuses.includes(status)) throw new ValidationError('Status tidak valid', 'INVALID_STATUS');
    return Promise.all((await merchantRepo.listApplications(status, Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 50)))).map(async merchant => {
      const { officialPhoneHash, officialAccountHash, ...data } = merchant;
      return { ...data, effectiveStatus: (await this.effectiveStatus({ officialPhoneHash, officialAccountHash, ...data })).status };
    }));
  }

  static async moderate(id, { action, review_note: note }) {
    if (!['APPROVE', 'UNDER_REVIEW', 'REVOKE'].includes(action)) throw new ValidationError('Aksi tidak valid', 'INVALID_ACTION');
    const review_note = note == null || note === '' ? null : boundedText(note, 'catatan', 1000);
    const result = await merchantRepo.moderate(id, merchant => {
      if (action !== 'APPROVE') return { status: action === 'REVOKE' ? 'REVOKED' : 'UNDER_REVIEW', review_note };
      const now = new Date();
      const months = plans.get(merchant.planTier)?.[0] || 6;
      return { status: 'VERIFIED', verified_at: now.toISOString(), expires_at: endsAfterMonths(now, months), review_note };
    });
    return { id, status: result.status, effectiveStatus: (await this.effectiveStatus(result)).status, expiresAt: result.expiresAt };
  }

  static async effectiveStatus(merchant) {
    const { score, count } = await merchantRepo.channelState([merchant.officialPhoneHash, merchant.officialAccountHash].filter(Boolean));
    let status = ({ CLEAN: 'VERIFIED', SUSPENDED: 'UNDER_REVIEW' })[merchant.status] || merchant.status;
    if (status === 'VERIFIED' && (score > 0 || count > 0)) status = 'UNDER_REVIEW';
    if (status === 'VERIFIED' && (merchant.expiresAt ? !(Date.parse(merchant.expiresAt) > Date.now()) : merchant.planTier)) status = 'EXPIRED';
    return { status, score, count };
  }

  static async lookup(hash) {
    const candidates = await merchantRepo.lookupChannels(hash);
    if (candidates.length !== 1) return {};
    const [merchant] = candidates;
    const { status } = await this.effectiveStatus(merchant);
    if (status !== 'VERIFIED') return { merchant_status: status, ...(status === 'UNDER_REVIEW' ? { merchant_notice: warning } : {}) };
    if (!merchant.verifiedAt || !merchant.officialPhoneHash || !merchant.officialAccountHash) return {};
    return { verified_merchant: { slug: merchant.slug, business_name: merchant.name, category: merchant.category,
      verified_at: merchant.verifiedAt, profile_url: profileUrl(merchant.slug) } };
  }
  /**
   * Retrieve a verified merchant Trust-Badge profile by slug.
   */
  static async getMerchantBySlug(slug, { legacy = false } = {}) {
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

    const { score: channelRiskScore, count, status } = await this.effectiveStatus(merchant);
    const verified = status === 'VERIFIED';
    if (!merchant.verifiedAt) throw new NotFoundError('Profil publik belum tersedia', 'MERCHANT_NOT_FOUND');

    return {
      slug: merchant.slug,
      name: merchant.name,
      category: merchant.category,
      city: merchant.city,
      verificationLevel: merchant.verificationLevel,
      verified,
      trustBadge: verified ? merchant.trustBadge : null,
      status: legacy && verified && merchant.status === 'CLEAN' ? 'CLEAN' : status,
      activeReportCount: count,
      expiresAt: merchant.expiresAt,
      profileUrl: profileUrl(merchant.slug),
      notice: status === 'UNDER_REVIEW' ? warning : null,
      officialChannels: {
        phoneMasked: merchant.officialPhoneMasked,
        bankCode: merchant.officialBankCode,
        bankName: merchant.bankName,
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
