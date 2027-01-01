// repositories/EntityRepository.js
/**
 * EntityRepository — Manages canonical entities and atomic cumulative risk_score_history.
 */
const { v4: uuidv4 } = require('uuid');
const sqliteDb = require('./sqliteDb');
const { NotFoundError, ValidationError } = require('../utils/errors');

class EntityRepository {
  async findById(id, trx = null) {
    const db = trx || (await sqliteDb.ensureReady());
    const row = await db('entities').where({ id }).first();
    return row ? this._mapEntity(row) : null;
  }

  async findByLookupHash(lookupHash, trx = null) {
    const db = trx || (await sqliteDb.ensureReady());
    const row = await db('entities').where({ lookup_hash: lookupHash }).first();
    return row ? this._mapEntity(row) : null;
  }

  async findOrCreate({
    entityType,
    lookupHash,
    bankCode = null,
    maskedDisplay,
    maskedValue = null,
    caseGroupId = null,
    accountHolderName = null,
    nameValidated = false,
  }, trx = null) {
    const db = trx || (await sqliteDb.ensureReady());
    const existing = await db('entities').where({ lookup_hash: lookupHash }).first();
    if (existing) {
      const patch = {};
      if (maskedValue && !existing.masked_value) patch.masked_value = maskedValue;
      if (caseGroupId && !existing.case_group_id) patch.case_group_id = caseGroupId;
      if (Object.keys(patch).length > 0) {
        patch.updated_at = new Date().toISOString();
        await db('entities').where({ id: existing.id }).update(patch);
        return this._mapEntity({ ...existing, ...patch });
      }
      return this._mapEntity(existing);
    }

    const now = new Date().toISOString();
    const record = {
      id: uuidv4(),
      entity_type: entityType,
      lookup_hash: lookupHash,
      bank_code: bankCode || null,
      masked_display: maskedDisplay,
      masked_value: maskedValue || maskedDisplay,
      case_group_id: caseGroupId || null,
      account_holder_name: accountHolderName || null,
      name_validated: nameValidated ? 1 : 0,
      risk_score: 0,
      approved_reports_count: 0,
      primary_category: null,
      moderation_status: 'pending',
      first_reported_at: null,
      last_reported_at: null,
      created_at: now,
      updated_at: now,
    };

    try {
      await db('entities').insert(record);
      return this._mapEntity(record);
    } catch (err) {
      // Handle race condition on unique lookup_hash
      const raced = await db('entities').where({ lookup_hash: lookupHash }).first();
      if (raced) return this._mapEntity(raced);
      throw err;
    }
  }

  async updateAccountHolder(entityId, { accountHolderName, nameValidated }, trx = null) {
    const db = trx || (await sqliteDb.ensureReady());
    const now = new Date().toISOString();
    await db('entities')
      .where({ id: entityId })
      .update({
        account_holder_name: accountHolderName || null,
        name_validated: nameValidated ? 1 : 0,
        updated_at: now,
      });
    return this.findById(entityId, db);
  }

  /**
   * Atomically accumulate delta onto entity risk_score within a DB transaction,
   * clamping to [0, 100] and recording an immutable row in risk_score_history.
   *
   * @param {string} entityId
   * @param {number} delta
   * @param {Object} metadata
   * @param {string} metadata.reason
   * @param {string} metadata.sourceType
   * @param {string|null} [metadata.sourceRefId]
   * @param {boolean} [metadata.incrementApprovedReports]
   * @param {string|null} [metadata.category]
   * @param {string|null} [metadata.reportedAt]
   * @param {Object|null} [externalTrx]
   */
  async accumulateScore(entityId, delta, metadata = {}, externalTrx = null) {
    const numericDelta = Number(delta);
    if (!Number.isFinite(numericDelta)) {
      throw new ValidationError('Score delta harus berupa angka valid', 'INVALID_SCORE_DELTA');
    }

    const execute = async (trx) => {
      const entity = await trx('entities').where({ id: entityId }).first();
      if (!entity) {
        throw new NotFoundError(`Entitas tidak ditemukan: ${entityId}`, 'ENTITY_NOT_FOUND');
      }

      const previousScore = Number(entity.risk_score) || 0;
      const roundedDelta = Math.round(numericDelta);
      const newScore = Math.max(0, Math.min(100, previousScore + roundedDelta));
      const now = new Date().toISOString();

      const updateFields = {
        risk_score: newScore,
        updated_at: now,
      };

      if (metadata.incrementApprovedReports) {
        updateFields.approved_reports_count = (Number(entity.approved_reports_count) || 0) + 1;
        updateFields.last_reported_at = metadata.reportedAt || now;
        updateFields.moderation_status = 'approved';
        if (!entity.first_reported_at) {
          updateFields.first_reported_at = metadata.reportedAt || now;
        }
        if (metadata.category) {
          updateFields.primary_category = metadata.category;
        }
        if (metadata.maskedValue) {
          updateFields.masked_value = metadata.maskedValue;
        }
        if (metadata.caseGroupId && !entity.case_group_id) {
          updateFields.case_group_id = metadata.caseGroupId;
        }
        if (metadata.curatedLabel) {
          updateFields.curated_label = metadata.curatedLabel;
        }
      }

      await trx('entities').where({ id: entityId }).update(updateFields);

      // Hook for deterministic atomic rollback testing
      if (typeof metadata.onBeforeHistoryInsert === 'function') {
        await metadata.onBeforeHistoryInsert(trx);
      }

      const reason = metadata.reason;
      const sourceType = metadata.sourceType;
      if (!reason || !sourceType) {
        throw new ValidationError(
          'Metadata reason dan sourceType wajib diisi untuk risk_score_history',
          'INVALID_HISTORY_METADATA'
        );
      }

      const historyEntry = {
        id: uuidv4(),
        entity_id: entityId,
        previous_score: previousScore,
        delta: roundedDelta,
        new_score: newScore,
        reason,
        source_type: sourceType,
        source_ref_id: metadata.sourceRefId != null ? String(metadata.sourceRefId) : null,
        created_at: now,
      };

      await trx('risk_score_history').insert(historyEntry);

      const updated = await trx('entities').where({ id: entityId }).first();
      return {
        entity: this._mapEntity(updated),
        historyEntry,
        previousScore,
        delta: roundedDelta,
        newScore,
      };
    };

    if (externalTrx) {
      return execute(externalTrx);
    }

    const db = await sqliteDb.ensureReady();
    return db.transaction(execute);
  }

  async getScoreHistory(entityId, limit = 50) {
    const db = await sqliteDb.ensureReady();
    return db('risk_score_history')
      .where({ entity_id: entityId })
      .orderBy('created_at', 'desc')
      .limit(limit);
  }

  _mapEntity(row) {
    return {
      id: row.id,
      entityType: row.entity_type,
      lookupHash: row.lookup_hash,
      bankCode: row.bank_code || null,
      maskedDisplay: row.masked_display,
      maskedValue: row.masked_value || row.masked_display,
      caseGroupId: row.case_group_id || null,
      moderationStatus: row.moderation_status || 'pending',
      curatedLabel: row.curated_label || null,
      accountHolderName: row.account_holder_name || null,
      nameValidated: Boolean(row.name_validated),
      riskScore: Number(row.risk_score) || 0,
      approvedReportsCount: Number(row.approved_reports_count) || 0,
      primaryCategory: row.primary_category || null,
      sourceType: row.source_type || 'community',
      sourceName: row.source_name || 'community',
      recencyDecayed: Boolean(row.recency_decayed),
      firstReportedAt: row.first_reported_at || null,
      lastReportedAt: row.last_reported_at || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}

module.exports = new EntityRepository();
