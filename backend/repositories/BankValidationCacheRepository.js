// repositories/BankValidationCacheRepository.js
/**
 * BankValidationCacheRepository — Persistent cache for bank account holder validation
 * to avoid duplicate paid provider API hits for the same BANK_CODE:ACCOUNT_NUMBER.
 */
const sqliteDb = require('./sqliteDb');

class BankValidationCacheRepository {
  async get(lookupKey) {
    const db = await sqliteDb.ensureReady();
    const row = await db('bank_validation_cache').where({ lookup_key: lookupKey }).first();
    if (!row) return null;

    if (new Date(row.expires_at).getTime() <= Date.now()) {
      await db('bank_validation_cache').where({ lookup_key: lookupKey }).del();
      return null;
    }

    return {
      lookupKey: row.lookup_key,
      bankCode: row.bank_code,
      accountHolderName: row.account_holder_name || null,
      nameValidated: Boolean(row.name_validated),
      providerId: row.provider_id || null,
      expiresAt: row.expires_at,
      createdAt: row.created_at,
    };
  }

  async set({
    lookupKey,
    bankCode,
    accountHolderName = null,
    nameValidated = false,
    providerId = null,
    ttlSeconds = 86400,
  }) {
    const db = await sqliteDb.ensureReady();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000).toISOString();
    const record = {
      lookup_key: lookupKey,
      bank_code: bankCode,
      account_holder_name: accountHolderName || null,
      name_validated: nameValidated ? 1 : 0,
      provider_id: providerId || null,
      expires_at: expiresAt,
      created_at: now.toISOString(),
    };

    const existing = await db('bank_validation_cache').where({ lookup_key: lookupKey }).first();
    if (existing) {
      await db('bank_validation_cache').where({ lookup_key: lookupKey }).update(record);
    } else {
      await db('bank_validation_cache').insert(record);
    }
    return record;
  }

  async delete(lookupKey) {
    const db = await sqliteDb.ensureReady();
    await db('bank_validation_cache').where({ lookup_key: lookupKey }).del();
  }
}

module.exports = new BankValidationCacheRepository();
