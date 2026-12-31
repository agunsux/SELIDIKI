// services/verifiedSellerService.js
/**
 * VerifiedSellerService — v1.14 Verified Seller Badge (/v/[slug], /verifikasi-penjual, /admin)
 *
 * UU PDP compliant:
 *  - Stores masked phone/account + keyed HMAC-SHA256 hashes only (zero raw PII / NIK / KTP).
 *  - Public endpoint returns ONLY status === 'verified' sellers with masked data.
 *  - Admin approve/suspend/revoke writes an entry into moderation_audit_logs.
 */
const { verifiedSellerRepo, moderationAuditRepo } = require('../repositories');
const EntityNormalizer = require('../utils/entityNormalizer');
const { ValidationError, NotFoundError, ConflictError } = require('../utils/errors');

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ALLOWED_CATEGORIES = new Set(['umkm', 'jastip', 'gadget', 'otomotif', 'jasa', 'lainnya']);
const ALLOWED_STATUSES = new Set(['pending', 'verified', 'suspended', 'revoked']);
const ALLOWED_TIERS = new Set(['pilot_basic', 'verified_business']);

const CATEGORY_LABELS = Object.freeze({
  umkm: 'UMKM',
  jastip: 'Jasa Titip (Jastip)',
  gadget: 'Gadget & Elektronik',
  otomotif: 'Otomotif',
  jasa: 'Jasa',
  lainnya: 'Lainnya',
});

function sanitizeText(value, fieldLabel, minLen, maxLen) {
  const trimmed = typeof value === 'string' ? value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim() : '';
  if (trimmed.length < minLen || trimmed.length > maxLen) {
    throw new ValidationError(`${fieldLabel} harus ${minLen}–${maxLen} karakter.`, 'INVALID_SELLER_FIELD');
  }
  return trimmed;
}

function sanitizePlatformLinks(rawLinks) {
  if (!rawLinks) return [];
  const arr = Array.isArray(rawLinks)
    ? rawLinks
    : String(rawLinks)
        .split(/\r?\n|,/)
        .map((s) => s.trim())
        .filter(Boolean);
  if (arr.length > 5) {
    throw new ValidationError('Maksimal 5 tautan platform toko.', 'TOO_MANY_LINKS');
  }
  const clean = [];
  for (const item of arr) {
    try {
      const url = new URL(String(item).trim());
      if (url.protocol !== 'https:' || url.username || url.password || url.port) {
        throw new Error('bad protocol');
      }
      url.search = '';
      url.hash = '';
      clean.push(url.toString().slice(0, 300));
    } catch {
      throw new ValidationError('Setiap tautan platform wajib berupa URL https:// yang valid.', 'INVALID_PLATFORM_LINK');
    }
  }
  return clean;
}

function toPublicView(seller) {
  return {
    slug: seller.slug,
    businessName: seller.businessName,
    category: seller.category,
    categoryLabel: CATEGORY_LABELS[seller.category] || 'UMKM',
    city: seller.city,
    platformLinks: seller.platformLinks,
    maskedPhone: seller.maskedPhone,
    bankCode: seller.bankCode,
    maskedAccount: seller.maskedAccount,
    status: seller.status,
    verificationTier: seller.verificationTier,
    verificationLabel:
      seller.verificationTier === 'verified_business'
        ? 'Terverifikasi Usaha SELIDIKI'
        : 'Terverifikasi Pilot SELIDIKI',
    verifiedAt: seller.verifiedAt,
    notesPublic: seller.notesPublic,
    profileUrl: `https://selidiki.id/v/${seller.slug}`,
    disclaimer:
      'Lencana ini menunjukkan identitas toko dan kanal kontak telah melalui peninjauan pilot SELIDIKI, bukan jaminan mutlak transaksi. Tetap pastikan kesesuaian nama rekening sebelum transfer.',
  };
}

function toAdminView(seller) {
  return {
    id: seller.id,
    slug: seller.slug,
    businessName: seller.businessName,
    category: seller.category,
    categoryLabel: CATEGORY_LABELS[seller.category] || 'UMKM',
    city: seller.city,
    platformLinks: seller.platformLinks,
    maskedPhone: seller.maskedPhone,
    bankCode: seller.bankCode,
    maskedAccount: seller.maskedAccount,
    status: seller.status,
    verificationTier: seller.verificationTier,
    verifiedAt: seller.verifiedAt,
    notesPublic: seller.notesPublic,
    moderationNote: seller.moderationNote,
    createdAt: seller.createdAt,
    updatedAt: seller.updatedAt,
  };
}

class VerifiedSellerService {
  static async apply(body = {}) {
    const slug = String(body.slug || '').trim().toLowerCase();
    if (!SLUG_REGEX.test(slug) || slug.length < 3 || slug.length > 64 || slug === 'contoh') {
      throw new ValidationError(
        'Slug toko harus 3–64 karakter (huruf kecil, angka, dan tanda hubung).',
        'INVALID_SLUG'
      );
    }

    const businessName = sanitizeText(body.businessName ?? body.business_name, 'Nama usaha', 2, 120);
    const rawCategory = String(body.category || 'umkm').trim().toLowerCase();
    if (!ALLOWED_CATEGORIES.has(rawCategory)) {
      throw new ValidationError('Kategori usaha tidak valid.', 'INVALID_CATEGORY');
    }
    const city = body.city ? sanitizeText(body.city, 'Kota', 2, 80) : null;
    const platformLinks = sanitizePlatformLinks(body.platformLinks ?? body.platform_links);

    const normPhone = EntityNormalizer.normalizePhone(
      sanitizeText(body.phone ?? body.phoneNumber, 'Nomor HP/WhatsApp', 8, 32)
    );
    const bankCodeInput = sanitizeText(body.bankCode ?? body.bank_code, 'Kode bank', 2, 24).toUpperCase();
    const normAccount = EntityNormalizer.normalizeBankAccount(
      sanitizeText(body.accountNumber ?? body.account_number, 'Nomor rekening', 6, 32),
      bankCodeInput
    );

    const notesPublic = body.notesPublic ?? body.notes_public
      ? sanitizeText(body.notesPublic ?? body.notes_public, 'Catatan toko publik', 2, 240)
      : null;

    const contactSource = String(body.applicantContact ?? body.applicant_contact ?? '').trim();
    const applicantContactHash = contactSource
      ? EntityNormalizer.computeScopedHash('seller_applicant', contactSource.toLowerCase())
      : null;

    const existing = await verifiedSellerRepo.findBySlug(slug);
    if (existing) {
      throw new ConflictError('Slug toko tersebut sudah terdaftar. Gunakan slug lain.', 'SLUG_ALREADY_EXISTS');
    }

    const rawTier = String(body.verificationTier ?? body.verification_tier ?? 'pilot_basic').trim().toLowerCase();
    const verificationTier = ALLOWED_TIERS.has(rawTier) ? rawTier : 'pilot_basic';

    const created = await verifiedSellerRepo.createApplication({
      slug,
      businessName,
      category: rawCategory,
      city,
      platformLinks,
      maskedPhone: normPhone.maskedDisplay,
      phoneHmac: normPhone.lookupHash,
      bankCode: normAccount.bankCode,
      maskedAccount: normAccount.maskedDisplay,
      accountHmac: normAccount.lookupHash,
      verificationTier,
      notesPublic,
      applicantContactHash,
    });

    return {
      id: created.id,
      slug: created.slug,
      status: created.status,
      businessName: created.businessName,
      maskedPhone: created.maskedPhone,
      bankCode: created.bankCode,
      maskedAccount: created.maskedAccount,
      profileUrl: `https://selidiki.id/v/${created.slug}`,
      message:
        'Pengajuan Verified Seller Pilot berhasil diterima dan berstatus menunggu peninjauan admin. Tidak ada data mentah (HP/rekening/KTP) yang dipublikasikan.',
    };
  }

  static async getPublicBySlug(slug) {
    const cleanSlug = String(slug || '').trim().toLowerCase();
    if (!SLUG_REGEX.test(cleanSlug) || cleanSlug.length > 64) {
      throw new NotFoundError('Profil penjual tidak ditemukan.', 'SELLER_NOT_FOUND');
    }
    const seller = await verifiedSellerRepo.findBySlug(cleanSlug);
    if (!seller || seller.status !== 'verified') {
      throw new NotFoundError('Profil penjual terverifikasi tidak ditemukan.', 'SELLER_NOT_FOUND');
    }
    return toPublicView(seller);
  }

  static async findActiveMatchesByHashes(hashes = []) {
    const rows = await verifiedSellerRepo.findActiveByHashes(hashes);
    return rows.map((row) => ({
      slug: row.slug,
      businessName: row.businessName,
      category: row.category,
      categoryLabel: CATEGORY_LABELS[row.category] || 'UMKM',
      city: row.city,
      verificationTier: row.verificationTier,
      verifiedAt: row.verifiedAt,
      maskedPhone: row.maskedPhone,
      bankCode: row.bankCode,
      maskedAccount: row.maskedAccount,
      profileUrl: `https://selidiki.id/v/${row.slug}`,
    }));
  }

  static async listForAdmin({ status = null, limit = 100 } = {}) {
    const normalizedStatus = status ? String(status).trim().toLowerCase() : null;
    if (normalizedStatus && !ALLOWED_STATUSES.has(normalizedStatus)) {
      throw new ValidationError('Filter status tidak valid.', 'INVALID_STATUS');
    }
    const safeLimit = Math.min(200, Math.max(1, Number.parseInt(String(limit), 10) || 100));
    const rows = await verifiedSellerRepo.listAll({ status: normalizedStatus, limit: safeLimit });
    return rows.map(toAdminView);
  }

  static async moderateStatus(id, { status, note = '', moderatorId = 'admin', notesPublic } = {}) {
    const sellerId = String(id || '').trim();
    if (!sellerId) {
      throw new ValidationError('ID penjual wajib diisi.', 'INVALID_SELLER_ID');
    }
    const targetStatus = String(status || '').trim().toLowerCase();
    if (!ALLOWED_STATUSES.has(targetStatus)) {
      throw new ValidationError(
        'Status harus salah satu dari: pending, verified, suspended, revoked.',
        'INVALID_STATUS'
      );
    }

    const existing = await verifiedSellerRepo.findById(sellerId);
    if (!existing) {
      throw new NotFoundError('Data pengajuan penjual tidak ditemukan.', 'SELLER_NOT_FOUND');
    }

    const cleanNote = note ? String(note).trim().slice(0, 500) : null;
    const verifiedAt =
      targetStatus === 'verified' ? existing.verifiedAt || new Date().toISOString() : undefined;

    const updated = await verifiedSellerRepo.updateStatus(sellerId, {
      status: targetStatus,
      verifiedAt,
      moderationNote: cleanNote,
      notesPublic: notesPublic !== undefined ? (notesPublic ? String(notesPublic).trim().slice(0, 240) : null) : undefined,
    });

    await moderationAuditRepo
      .insert({
        action: `VERIFIED_SELLER_${targetStatus.toUpperCase()}`,
        actorId: String(moderatorId || 'admin'),
        targetType: 'VERIFIED_SELLER',
        targetId: updated.id,
        details: {
          slug: updated.slug,
          previousStatus: existing.status,
          newStatus: targetStatus,
          note: cleanNote,
        },
      })
      .catch(() => {});

    return toAdminView(updated);
  }
}

VerifiedSellerService.CATEGORY_LABELS = CATEGORY_LABELS;
VerifiedSellerService.ALLOWED_CATEGORIES = ALLOWED_CATEGORIES;
VerifiedSellerService.ALLOWED_STATUSES = ALLOWED_STATUSES;

module.exports = VerifiedSellerService;
