// services/waitlistService.js
/**
 * WaitlistService — Public Beta waitlist registration (Pro / Verified UMKM / API B2B).
 * UU PDP compliant: hashes email with HMAC-SHA256 before persistence; never stores plaintext email.
 */
const { waitlistRepo } = require('../repositories');
const EntityNormalizer = require('../utils/entityNormalizer');
const { ValidationError } = require('../utils/errors');

const EMAIL_REGEX = /^[^\s@]{1,64}@[^\s@]{1,180}\.[^\s@]{2,}$/;
const { randomUUID } = require('node:crypto');
const FIELD_PLANS = new Set(['personal_early', 'family_early', 'keluarga_tahunan']);
const ALLOWED_PLANS = new Set([
  'pro_umkm',
  'pro',
  'pro_individu',
  'verified_umkm',
  'verified_seller_pro',
  'api_b2b',
  'android_beta',
  ...FIELD_PLANS,
]);

class WaitlistService {
  static async register({ email, planInterest = 'pro_umkm', note = null, deviceCount = null } = {}) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const rawPlan = String(planInterest || 'pro_umkm').trim().toLowerCase();
    const field = FIELD_PLANS.has(rawPlan);
    const phone = field && /^(?:08|\+?628)\d{7,11}$/.test(cleanEmail) ? cleanEmail.replace(/^(?:0|\+?62)/, '62') : null;
    if (!(field && !cleanEmail) && !phone && (cleanEmail.length > 254 || !EMAIL_REGEX.test(cleanEmail))) {
      throw new ValidationError('Masukkan alamat email yang valid.', 'INVALID_EMAIL');
    }

    const normalizedPlan = ALLOWED_PLANS.has(rawPlan) ? rawPlan : 'pro_umkm';
    const cleanNote = note ? String(note).trim().slice(0, 300) : null;
    const parsedDevices =
      deviceCount !== null && deviceCount !== undefined && deviceCount !== ''
        ? Number.parseInt(String(deviceCount), 10)
        : null;
    const safeDeviceCount =
      Number.isInteger(parsedDevices) && parsedDevices >= 1 && parsedDevices <= 20 ? parsedDevices : null;

    const emailHash = EntityNormalizer.computeScopedHash(phone ? 'waitlist_phone' : cleanEmail ? 'waitlist_email' : 'waitlist_anonymous', phone || cleanEmail || randomUUID());
    const { created, entry } = await waitlistRepo.upsert({
      emailHash,
      planInterest: normalizedPlan,
      note: cleanNote,
      deviceCount: safeDeviceCount,
    });

    const isFamilyPlan = normalizedPlan === 'keluarga_tahunan' || normalizedPlan === 'family_early';
    return {
      created,
      status: created ? 'REGISTERED' : 'ALREADY_REGISTERED',
      planInterest: entry.planInterest,
      deviceCount: entry.deviceCount ?? null,
      monetizationEnabled: process.env.MONETIZATION_ENABLED === 'true',
      message: isFamilyPlan
        ? 'Terima kasih. Minat paket SELIDIKI Keluarga Anda sudah tercatat (uji minat pre-order tanpa biaya).'
        : field
          ? 'Terima kasih. Minat Anda sudah tercatat.'
          : created
            ? 'Anda terdaftar dalam daftar tunggu Paket Pro & Verified UMKM (100% gratis selama Public Beta).'
            : 'Email Anda sudah tercatat dalam daftar tunggu Public Beta SELIDIKI.',
    };
  }
}

module.exports = WaitlistService;
