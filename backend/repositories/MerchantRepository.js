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

  async upsert({
    slug,
    name,
    category = 'General',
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

    const existing = await db('merchants').where({ slug: normalizedSlug }).first();
    if (existing) {
      await db('merchants')
        .where({ slug: normalizedSlug })
        .update({
          name,
          category,
          official_phone_masked: officialPhoneMasked,
          official_phone_hash: officialPhoneHash,
          official_bank_code: officialBankCode,
          official_account_masked: officialAccountMasked,
          official_account_hash: officialAccountHash,
          trust_badge: trustBadge,
          status,
          verified_at: verifiedAt || existing.verified_at || now,
          updated_at: now,
        });
      return this.findBySlug(normalizedSlug);
    }

    const record = {
      id: uuidv4(),
      slug: normalizedSlug,
      name,
      category,
      official_phone_masked: officialPhoneMasked,
      official_phone_hash: officialPhoneHash,
      official_bank_code: officialBankCode,
      official_account_masked: officialAccountMasked,
      official_account_hash: officialAccountHash,
      trust_badge: trustBadge,
      status,
      verified_at: verifiedAt || now,
      created_at: now,
      updated_at: now,
    };

    await db('merchants').insert(record);
    return this._mapMerchant(record);
  }

  async list(limit = 50) {
    const db = await sqliteDb.ensureReady();
    const rows = await db('merchants').orderBy('name', 'asc').limit(limit);
    return rows.map((r) => this._mapMerchant(r));
  }

  _mapMerchant(row) {
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      category: row.category || 'General',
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
