// services/waitlistService.js
/**
 * WaitlistService — Public Beta waitlist registration (Pro / Verified UMKM / API B2B).
 * UU PDP compliant: hashes email with HMAC-SHA256 before persistence; never stores plaintext email.
 */
const { waitlistRepo } = require('../repositories');
const EntityNormalizer = require('../utils/entityNormalizer');
const { ValidationError } = require('../utils/errors');

const EMAIL_REGEX = /^[^\s@]{1,64}@[^\s@]{1,180}\.[^\s@]{2,}$/;
const ALLOWED_PLANS = new Set(['pro_umkm', 'pro', 'verified_umkm', 'api_b2b', 'android_beta']);

class WaitlistService {
  static async register({ email, planInterest = 'pro_umkm', note = null } = {}) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || cleanEmail.length > 254 || !EMAIL_REGEX.test(cleanEmail)) {
      throw new ValidationError('Masukkan alamat email yang valid.', 'INVALID_EMAIL');
    }

    const rawPlan = String(planInterest || 'pro_umkm').trim().toLowerCase();
    const normalizedPlan = ALLOWED_PLANS.has(rawPlan) ? rawPlan : 'pro_umkm';
    const cleanNote = note ? String(note).trim().slice(0, 300) : null;

    const emailHash = EntityNormalizer.computeScopedHash('waitlist_email', cleanEmail);
    const { created, entry } = await waitlistRepo.upsert({
      emailHash,
      planInterest: normalizedPlan,
      note: cleanNote,
    });

    return {
      created,
      status: created ? 'REGISTERED' : 'ALREADY_REGISTERED',
      planInterest: entry.planInterest,
      monetizationEnabled: process.env.MONETIZATION_ENABLED === 'true',
      message: created
        ? 'Anda terdaftar dalam daftar tunggu Paket Pro & Verified UMKM (100% gratis selama Public Beta).'
        : 'Email Anda sudah tercatat dalam daftar tunggu Public Beta SELIDIKI.',
    };
  }
}

module.exports = WaitlistService;
