// repositories/MerchantRepository.js
/**
 * MerchantRepository — Manages verified merchant Trust-Badge profiles.
 */
const { v4: uuidv4 } = require('uuid');
const sqliteDb = require('./sqliteDb');

class MerchantRepository {
  async findBySlug(slug) {
    const db = await sqliteDb.ensureReady();
    const row = await db('merchants').where({ slug: String(slug).toLowerCase() }).first();
    return row ? this._mapMerchant(row) : null;
  }

  async upsert(payload) {
    return (await this.upsertWithOutcome(payload)).merchant;
  }

  async upsertWithOutcome({
    slug,
    name,
    category = 'General',
    city = undefined,
    verificationLevel = undefined,
    officialPhoneMasked = null,
    officialPhoneHash = null,
    officialBankCode = null,
    officialAccountMasked = null,
    officialAccountHash = null,
    trustBadge = 'VERIFIED_MERCHANT',
    status = 'CLEAN',
    verifiedAt = null,
  }) {
    const db = await sqliteDb.ensureReady();
    const normalizedSlug = String(slug).trim().toLowerCase();
    const now = new Date().toISOString();

    const fields = {
      name,
      category,
      ...(city !== undefined ? { city } : {}),
      ...(verificationLevel !== undefined ? { verification_level: verificationLevel } : {}),
      official_phone_masked: officialPhoneMasked,
      official_phone_hash: officialPhoneHash,
      official_bank_code: officialBankCode,
      official_account_masked: officialAccountMasked,
      official_account_hash: officialAccountHash,
      trust_badge: trustBadge,
      status,
      updated_at: now,
    };
    return db.transaction(async trx => {
      const [inserted] = await trx('merchants').insert({
        ...fields, id: uuidv4(), slug: normalizedSlug, verified_at: verifiedAt || now, created_at: now,
      }).onConflict('slug').ignore().returning('*');
      if (inserted) return { created: true, merchant: this._mapMerchant(inserted) };
      const [updated] = await trx('merchants').where({ slug: normalizedSlug }).update({
        ...fields,
        verified_at: verifiedAt || trx.raw('COALESCE(verified_at, ?)', [now]),
      }).returning('*');
      return { created: false, merchant: this._mapMerchant(updated) };
    });
  }

  async list(limit = 50) {
    const db = await sqliteDb.ensureReady();
    const rows = await db('merchants').orderBy('name', 'asc').limit(limit);
    return rows.map((r) => this._mapMerchant(r));
  }

  async countActive() {
    const db = await sqliteDb.ensureReady();
    const row = await db('merchants')
      .whereRaw("UPPER(COALESCE(status, 'CLEAN')) != 'SUSPENDED'")
      .count('* as cnt')
      .first();
    return Number(row?.cnt || 0);
  }

  _mapMerchant(row) {
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      category: row.category || 'General',
      city: row.city || null,
      verificationLevel: row.verification_level || null,
      officialPhoneMasked: row.official_phone_masked || null,
      officialPhoneHash: row.official_phone_hash || null,
      officialBankCode: row.official_bank_code || null,
      officialAccountMasked: row.official_account_masked || null,
      officialAccountHash: row.official_account_hash || null,
      trustBadge: row.trust_badge || 'VERIFIED_MERCHANT',
      status: row.status || 'CLEAN',
      verifiedAt: row.verified_at || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}

module.exports = new MerchantRepository();
