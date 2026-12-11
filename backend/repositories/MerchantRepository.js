// repositories/MerchantRepository.js
/**
 * MerchantRepository — Manages verified merchant Trust-Badge profiles.
 */
const { v4: uuidv4 } = require('uuid');
const sqliteDb = require('./sqliteDb');
const { ConflictError, NotFoundError } = require('../utils/errors');

class MerchantRepository {
  async createApplication(fields) {
    const db = await sqliteDb.ensureReady();
    const now = new Date().toISOString();
    const [row] = await db('merchants').insert({ ...fields, id: uuidv4(), status: 'PENDING', created_at: now, updated_at: now })
      .onConflict('slug').ignore().returning('*');
    if (!row) throw new ConflictError('Slug sudah digunakan', 'DUPLICATE_SLUG');
    return this._mapMerchant(row);
  }

  async channelState(hashes) {
    const db = await sqliteDb.ensureReady();
    const entities = await db('entities').whereIn('lookup_hash', hashes).select('id', 'risk_score');
    const row = await db('fraud_reports').whereIn('entity_id', entities.map(entity => entity.id))
      .where(q => q.where('status', 'APPROVED').orWhere(pending => pending.where('status', 'PENDING')
        .whereRaw("(length(trim(coalesce(evidence_url, ''))) > 0 OR trim(coalesce(evidence, '')) NOT IN ('', '{}', '[]', 'null'))")))
      .count('* as count').first();
    return { score: Math.max(0, ...entities.map(entity => Number(entity.risk_score) || 0)), count: Number(row.count) };
  }

  async lookupChannels(hash) {
    const db = await sqliteDb.ensureReady();
    const rows = await db('merchants').whereIn('status', ['VERIFIED', 'UNDER_REVIEW', 'CLEAN'])
      .where(q => q.where('official_phone_hash', hash).orWhere('official_account_hash', hash)).limit(2);
    return rows.map(row => this._mapMerchant(row));
  }

  async listApplications(status, limit) {
    const db = await sqliteDb.ensureReady();
    const query = db('merchants').orderBy('created_at', 'desc').orderBy('id').limit(limit);
    if (status) query.whereIn('status', status === 'VERIFIED' ? ['VERIFIED', 'CLEAN'] : [status]);
    return (await query).map(row => this._mapMerchant(row));
  }

  async moderate(id, change) {
    const db = await sqliteDb.ensureReady();
    return db.transaction(async trx => {
      const row = await trx('merchants').where({ id }).first();
      if (!row) throw new NotFoundError('Pengajuan tidak ditemukan', 'MERCHANT_NOT_FOUND');
      const [updated] = await trx('merchants').where({ id }).update({ ...change(this._mapMerchant(row)), updated_at: new Date().toISOString() }).returning('*');
      return this._mapMerchant(updated);
    });
  }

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
      const existing = await trx('merchants').where({ slug: normalizedSlug }).first();
      if (existing.plan_tier || !['CLEAN', 'SUSPENDED'].includes(existing.status)) {
        throw new ConflictError('Gunakan alur moderasi pengajuan', 'MERCHANT_MODERATION_REQUIRED');
      }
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
      planTier: row.plan_tier || null,
      storeLinks: JSON.parse(row.store_links_json || '[]'),
      bankName: row.bank_name || null,
      accountHolderName: row.account_holder_name || null,
      verificationCode: row.verification_code || null,
      expiresAt: row.expires_at || null,
      reviewNote: row.review_note || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}

module.exports = new MerchantRepository();
