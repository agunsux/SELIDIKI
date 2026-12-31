// repositories/VerifiedSellerRepository.js
/**
 * VerifiedSellerRepository — SQLite persistence for v1.14 Verified Seller Badge (/v/[slug]).
 * Strictly stores masked phone/account + keyed HMAC-SHA256 hashes (zero raw PII).
 */
const { v4: uuidv4 } = require('uuid');
const sqliteDb = require('./sqliteDb');

function parseLinks(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v) => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function mapSeller(row) {
  if (!row) return null;
  return {
    id: row.id,
    slug: row.slug,
    businessName: row.business_name,
    category: row.category,
    city: row.city || null,
    platformLinks: parseLinks(row.platform_links_json),
    maskedPhone: row.masked_phone,
    phoneHmac: row.phone_hmac,
    bankCode: row.bank_code,
    maskedAccount: row.masked_account,
    accountHmac: row.account_hmac,
    status: row.status,
    verificationTier: row.verification_tier || 'pilot_basic',
    verifiedAt: row.verified_at || null,
    notesPublic: row.notes_public || null,
    moderationNote: row.moderation_note || null,
    applicantContactHash: row.applicant_contact_hash || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

class VerifiedSellerRepository {
  async createApplication(data) {
    const db = await sqliteDb.ensureReady();
    const now = new Date().toISOString();
    const record = {
      id: uuidv4(),
      slug: data.slug,
      business_name: data.businessName,
      category: data.category,
      city: data.city || null,
      platform_links_json: JSON.stringify(Array.isArray(data.platformLinks) ? data.platformLinks : []),
      masked_phone: data.maskedPhone,
      phone_hmac: data.phoneHmac,
      bank_code: data.bankCode,
      masked_account: data.maskedAccount,
      account_hmac: data.accountHmac,
      status: 'pending',
      verification_tier: data.verificationTier || 'pilot_basic',
      verified_at: null,
      notes_public: data.notesPublic || null,
      applicant_contact_hash: data.applicantContactHash || null,
      moderation_note: null,
      created_at: now,
      updated_at: now,
    };

    await db('verified_sellers').insert(record);
    return mapSeller(record);
  }

  async findBySlug(slug) {
    const db = await sqliteDb.ensureReady();
    const row = await db('verified_sellers').where({ slug }).first();
    return mapSeller(row);
  }

  async findById(id) {
    const db = await sqliteDb.ensureReady();
    const row = await db('verified_sellers').where({ id }).first();
    return mapSeller(row);
  }

  async findActiveByHashes(hashes = []) {
    const clean = hashes.filter(Boolean);
    if (clean.length === 0) return [];
    const db = await sqliteDb.ensureReady();
    const rows = await db('verified_sellers')
      .where({ status: 'verified' })
      .andWhere((qb) => {
        qb.whereIn('account_hmac', clean).orWhereIn('phone_hmac', clean);
      })
      .limit(5);
    return rows.map(mapSeller);
  }

  async listAll({ status = null, limit = 100 } = {}) {
    const db = await sqliteDb.ensureReady();
    let query = db('verified_sellers').orderBy('created_at', 'desc').limit(limit);
    if (status) query = query.where({ status });
    const rows = await query;
    return rows.map(mapSeller);
  }

  async updateStatus(id, { status, verifiedAt = undefined, moderationNote = null, notesPublic = undefined }) {
    const db = await sqliteDb.ensureReady();
    const now = new Date().toISOString();
    const patch = {
      status,
      moderation_note: moderationNote,
      updated_at: now,
    };
    if (verifiedAt !== undefined) patch.verified_at = verifiedAt;
    if (notesPublic !== undefined) patch.notes_public = notesPublic;

    const updatedCount = await db('verified_sellers').where({ id }).update(patch);
    if (!updatedCount) return null;
    const row = await db('verified_sellers').where({ id }).first();
    return mapSeller(row);
  }
}

module.exports = new VerifiedSellerRepository();
