// repositories/ModerationAuditRepository.js
/**
 * ModerationAuditRepository — Immutable audit log for report moderation & dispute actions.
 */
const { v4: uuidv4 } = require('uuid');
const sqliteDb = require('./sqliteDb');

class ModerationAuditRepository {
  async insert({ action, actorId = null, targetType, targetId, details = null }, trx = null) {
    const db = trx || (await sqliteDb.ensureReady());
    const record = {
      id: uuidv4(),
      action,
      actor_id: actorId || null,
      target_type: targetType,
      target_id: String(targetId),
      details: details ? JSON.stringify(details) : null,
      created_at: new Date().toISOString(),
    };
    await db('moderation_audit_logs').insert(record);
    return {
      ...record,
      details,
    };
  }

  async findByTarget(targetType, targetId) {
    const db = await sqliteDb.ensureReady();
    const rows = await db('moderation_audit_logs')
      .where({ target_type: targetType, target_id: String(targetId) })
      .orderBy('created_at', 'desc');
    return rows.map((r) => ({
      ...r,
      details: r.details ? JSON.parse(r.details) : null,
    }));
  }

  async list(limit = 50) {
    const db = await sqliteDb.ensureReady();
    const rows = await db('moderation_audit_logs')
      .orderBy('created_at', 'desc')
      .limit(limit);
    return rows.map((r) => ({
      ...r,
      details: r.details ? JSON.parse(r.details) : null,
    }));
  }
}

module.exports = new ModerationAuditRepository();
