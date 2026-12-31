// repositories/WaitlistRepository.js
/**
 * WaitlistRepository — Public Beta waitlist storage (UU PDP compliant).
 * Stores HMAC-SHA256 email_hash only; never persists plaintext email addresses.
 */
const { v4: uuidv4 } = require('uuid');
const sqliteDb = require('./sqliteDb');

class WaitlistRepository {
  async upsert({ emailHash, planInterest = 'pro_umkm', note = null, deviceCount = null }) {
    const db = await sqliteDb.ensureReady();
    const now = new Date().toISOString();
    const safeDeviceCount =
      Number.isInteger(deviceCount) && deviceCount >= 1 && deviceCount <= 20 ? deviceCount : null;

    const existing = await db('waitlist_entries').where({ email_hash: emailHash }).first();
    if (existing) {
      await db('waitlist_entries')
        .where({ id: existing.id })
        .update({
          plan_interest: planInterest,
          device_count: safeDeviceCount !== null ? safeDeviceCount : existing.device_count ?? null,
          note: note ? String(note).slice(0, 300) : existing.note,
          updated_at: now,
        });
      const updated = await db('waitlist_entries').where({ id: existing.id }).first();
      return { created: false, entry: this._map(updated) };
    }

    const record = {
      id: uuidv4(),
      email_hash: emailHash,
      plan_interest: planInterest,
      device_count: safeDeviceCount,
      note: note ? String(note).slice(0, 300) : null,
      created_at: now,
      updated_at: now,
    };

    try {
      await db('waitlist_entries').insert(record);
      return { created: true, entry: this._map(record) };
    } catch (err) {
      const msg = String(err?.message || '');
      if (err?.code === 'SQLITE_CONSTRAINT' || msg.includes('UNIQUE constraint failed')) {
        const raced = await db('waitlist_entries').where({ email_hash: emailHash }).first();
        if (raced) return { created: false, entry: this._map(raced) };
      }
      throw err;
    }
  }

  async countTotal() {
    const db = await sqliteDb.ensureReady();
    const row = await db('waitlist_entries').count('* as cnt').first();
    return Number(row?.cnt || 0);
  }

  _map(row) {
    return {
      id: row.id,
      emailHash: row.email_hash,
      planInterest: row.plan_interest,
      deviceCount: row.device_count ?? null,
      note: row.note || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}

module.exports = new WaitlistRepository();
