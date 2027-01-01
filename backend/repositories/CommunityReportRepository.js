// repositories/CommunityReportRepository.js
/**
 * CommunityReportRepository — Manages fraud_reports with PENDING isolation,
 * reporter deduplication, atomic moderation approval, velocity window counts,
 * and approved report stats for CommunityConfidenceService.
 */
const sqliteDb = require('./sqliteDb');
const { ConflictError, NotFoundError, UnauthorizedError, ValidationError } = require('../utils/errors');

class CommunityReportRepository {
  async insertSeedReports(records, entityRepo) {
    const db = await sqliteDb.ensureReady();
    return db.transaction(async trx => {
      let inserted = 0;
      for (const record of records) {
        if (await this.findByTrackingId(record.trackingId, trx)) continue;
        const entity = await entityRepo.findOrCreate(record, trx);
        if (await this.findActiveByEntityAndReporter(entity.id, record.reporterId, trx)) continue;
        await this.insertPendingReport({
          ...record, entityId: entity.id, targetHash: record.lookupHash, targetType: record.entityType,
        }, trx);
        inserted++;
      }
      return { inserted, skipped: records.length - inserted };
    });
  }

  async listForModeration({ status, limit }) {
    const db = await sqliteDb.ensureReady();
    const rows = await db('fraud_reports as r')
      .leftJoin('entities as e', 'e.id', 'r.entity_id')
      .select('r.id', 'r.tracking_id', 'r.entity_id', 'r.target_type', 'r.bank_code',
        'e.masked_display', 'r.masked_value', 'r.case_group_id', 'r.linked_role',
        'r.status', 'r.category', 'r.province', 'r.evidence', 'r.evidence_url',
        'r.evidence_summary', 'r.source_label', 'r.created_at')
      .where('r.status', status)
      .orderBy([{ column: 'r.created_at', order: 'desc' }, { column: 'r.id', order: 'desc' }])
      .limit(limit);
    return rows.map(row => ({
      id: row.id,
      trackingId: row.tracking_id,
      entity: {
        id: row.entity_id,
        type: row.target_type,
        bankCode: row.bank_code,
        maskedDisplay: row.masked_display || row.masked_value,
        maskedValue: row.masked_value || row.masked_display,
      },
      caseGroupId: row.case_group_id || null,
      linkedRole: row.linked_role || 'primary',
      status: row.status,
      category: row.category,
      province: row.province,
      sourceLabel: row.source_label || null,
      evidenceSummary: row.evidence_summary || null,
      evidenceMetadata: this._mapReport(row).evidence,
      evidenceRef: row.evidence_url,
      created_at: row.created_at,
    }));
  }

  async findActiveByEntityAndReporter(entityId, reporterId, trx = null) {
    const db = trx || (await sqliteDb.ensureReady());
    const row = await db('fraud_reports')
      .where({ entity_id: entityId, reporter_id: reporterId })
      .whereIn('status', ['PENDING', 'APPROVED'])
      .first();
    return row ? this._mapReport(row) : null;
  }

  async insertPendingReport({
    trackingId,
    entityId,
    reporterId,
    reporterSession,
    targetHash,
    targetType,
    bankCode = null,
    category,
    description = null,
    evidence = null,
    evidenceUrl = null,
    province = null,
    confidence = 50,
    caseGroupId = null,
    linkedRole = 'primary',
    maskedValue = null,
    evidenceSummary = null,
    sourceLabel = null,
    createdAt = null,
  }, externalTrx = null) {
    const now = createdAt || new Date().toISOString();

    const execute = async (trx) => {
      if (reporterSession && !await trx('user_sessions').where({ id: reporterSession.sessionId, user_id: reporterSession.userId })
        .whereNull('revoked_at').where('expires_at', '>', new Date().toISOString()).first()) {
        throw new UnauthorizedError('Sesi tidak valid atau telah berakhir.');
      }
      const existing = await this.findActiveByEntityAndReporter(entityId, reporterId, trx);
      if (existing) {
        throw new ConflictError(
          'Anda sudah memiliki laporan aktif untuk entitas ini',
          'DUPLICATE_REPORT',
          { existingReportId: existing.id, existingStatus: existing.status }
        );
      }

      const record = {
        tracking_id: trackingId,
        entity_id: entityId,
        reporter_id: reporterId,
        target_hash: targetHash,
        target_type: targetType,
        bank_code: bankCode || null,
        category,
        description: description ? String(description).slice(0, 2000) : null,
        evidence: evidence ? (typeof evidence === 'string' ? evidence : JSON.stringify(evidence)) : null,
        evidence_url: evidenceUrl || null,
        province: province ? String(province).trim() : null,
        status: 'PENDING',
        confidence,
        case_group_id: caseGroupId || null,
        linked_role: linkedRole === 'linked' ? 'linked' : 'primary',
        masked_value: maskedValue || null,
        evidence_summary: evidenceSummary ? String(evidenceSummary).slice(0, 500) : null,
        source_label: sourceLabel || null,
        created_at: now,
        updated_at: now,
      };

      try {
        const [insertedId] = await trx('fraud_reports').insert(record);
        const created = await trx('fraud_reports').where({ id: insertedId }).first();
        return this._mapReport(created);
      } catch (err) {
        const msg = String(err?.message || '');
        if (
          err?.code === 'SQLITE_CONSTRAINT' ||
          err?.code === '23505' ||
          msg.includes('UNIQUE constraint failed')
        ) {
          throw new ConflictError(
            'Anda sudah memiliki laporan aktif untuk entitas ini',
            'DUPLICATE_REPORT'
          );
        }
        throw err;
      }
    };

    if (externalTrx) {
      return execute(externalTrx);
    }
    const db = await sqliteDb.ensureReady();
    return db.transaction(execute);
  }

  async findById(id, trx = null) {
    const db = trx || (await sqliteDb.ensureReady());
    const row = await db('fraud_reports').where({ id }).first();
    return row ? this._mapReport(row) : null;
  }

  async findByTrackingId(trackingId, trx = null) {
    const db = trx || (await sqliteDb.ensureReady());
    const row = await db('fraud_reports').where({ tracking_id: trackingId }).first();
    return row ? this._mapReport(row) : null;
  }

  async listByEntity(entityId, { status = null } = {}) {
    const db = await sqliteDb.ensureReady();
    let query = db('fraud_reports').where({ entity_id: entityId });
    if (status) {
      query = query.where({ status: String(status).toUpperCase() });
    }
    const rows = await query.orderBy('created_at', 'desc');
    return rows.map((r) => this._mapReport(r));
  }

  /**
   * Atomically moderate a report (APPROVED or REJECTED).
   * Only APPROVED triggers atomic EntityRepository.accumulateScore() + audit log inside the same transaction.
   */
  async moderateReport(reportId, {
    status,
    moderatorId,
    note = '',
    scoreDelta = 10,
    reason = null,
    onBeforeHistoryInsert = null,
  }, entityRepo, auditRepo) {
    const normalizedStatus = String(status || '').toUpperCase();
    if (!['APPROVED', 'REJECTED'].includes(normalizedStatus)) {
      throw new ValidationError(
        'Status moderasi harus APPROVED atau REJECTED',
        'INVALID_MODERATION_STATUS'
      );
    }

    const db = await sqliteDb.ensureReady();
    return db.transaction(async (trx) => {
      const report = await trx('fraud_reports').where({ id: reportId }).first();
      if (!report) {
        throw new NotFoundError(`Laporan tidak ditemukan: ${reportId}`, 'REPORT_NOT_FOUND');
      }

      const currentStatus = String(report.status || 'PENDING').toUpperCase();
      if (currentStatus !== 'PENDING') {
        throw new ConflictError(
          `Laporan sudah dimoderasi dengan status ${currentStatus}`,
          'REPORT_ALREADY_MODERATED',
          { currentStatus }
        );
      }

      const now = new Date().toISOString();
      await trx('fraud_reports')
        .where({ id: reportId })
        .update({
          status: normalizedStatus,
          moderator_id: moderatorId || 'admin',
          moderation_note: note || null,
          moderated_at: now,
          updated_at: now,
        });

      let scoreUpdate = null;
      if (normalizedStatus === 'APPROVED') {
        scoreUpdate = await entityRepo.accumulateScore(
          report.entity_id,
          scoreDelta,
          {
            reason: reason || `Laporan ${report.tracking_id || report.id} disetujui moderator (${report.category})`,
            sourceType: 'REPORT_APPROVED',
            sourceRefId: String(report.id),
            incrementApprovedReports: true,
            category: report.category,
            reportedAt: report.created_at,
            maskedValue: report.masked_value || null,
            caseGroupId: report.case_group_id || null,
            curatedLabel: report.source_label === 'ojk_satgas_pasti'
              ? 'Rilis Resmi Satgas PASTI OJK'
              : 'Dilaporkan Komunitas — Terverifikasi Moderasi',
            onBeforeHistoryInsert,
          },
          trx
        );
      }

      const auditEntry = await auditRepo.insert(
        {
          action: normalizedStatus === 'APPROVED' ? 'REPORT_APPROVED' : 'REPORT_REJECTED',
          actorId: moderatorId || 'admin',
          targetType: 'fraud_report',
          targetId: String(report.id),
          details: {
            entityId: report.entity_id,
            trackingId: report.tracking_id,
            previousStatus: currentStatus,
            newStatus: normalizedStatus,
            note: note || null,
            scoreUpdate: scoreUpdate
              ? {
                  previousScore: scoreUpdate.previousScore,
                  delta: scoreUpdate.delta,
                  newScore: scoreUpdate.newScore,
                }
              : null,
          },
        },
        trx
      );

      const updated = await trx('fraud_reports').where({ id: reportId }).first();
      return {
        report: this._mapReport(updated),
        scoreUpdate,
        auditEntry,
      };
    });
  }

  /**
   * Count strictly valid (non-rejected) reports over rolling 1h, current 24h, and previous 24h windows.
   */
  async getVelocityCounts(entityIdOrHash, now = new Date()) {
    const db = await sqliteDb.ensureReady();
    const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
    const nowIso = new Date(nowMs).toISOString();
    const oneHourAgoIso = new Date(nowMs - 60 * 60 * 1000).toISOString();
    const twentyFourHoursAgoIso = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();
    const fortyEightHoursAgoIso = new Date(nowMs - 48 * 60 * 60 * 1000).toISOString();

    const baseQuery = () =>
      db('fraud_reports')
        .where(function () {
          this.where('entity_id', entityIdOrHash).orWhere('target_hash', entityIdOrHash);
        })
        .whereRaw("UPPER(COALESCE(status, 'PENDING')) != 'REJECTED'");

    const [last1hRow, last24hRow, prev24hRow] = await Promise.all([
      baseQuery()
        .where('created_at', '>=', oneHourAgoIso)
        .where('created_at', '<=', nowIso)
        .count('* as cnt')
        .first(),
      baseQuery()
        .where('created_at', '>=', twentyFourHoursAgoIso)
        .where('created_at', '<=', nowIso)
        .count('* as cnt')
        .first(),
      baseQuery()
        .where('created_at', '>=', fortyEightHoursAgoIso)
        .where('created_at', '<', twentyFourHoursAgoIso)
        .count('* as cnt')
        .first(),
    ]);

    return {
      reportsLast1h: Number(last1hRow?.cnt || 0),
      reportsLast24h: Number(last24hRow?.cnt || 0),
      reportsPrev24h: Number(prev24hRow?.cnt || 0),
    };
  }

  /**
   * Fetch all APPROVED reports for an entity (used by CommunityConfidenceService).
   */
  async getApprovedReports(entityIdOrHash) {
    const db = await sqliteDb.ensureReady();
    const rows = await db('fraud_reports')
      .select('id', 'reporter_id', 'province', 'created_at', 'category', 'confidence')
      .where(function () {
        this.where('entity_id', entityIdOrHash).orWhere('target_hash', entityIdOrHash);
      })
      .whereRaw("UPPER(COALESCE(status, 'PENDING')) = 'APPROVED'")
      .orderBy('created_at', 'asc');
    return rows;
  }

  async findTrending({ limit = 10, category = null } = {}) {
    const db = await sqliteDb.ensureReady();
    let query = db('fraud_reports')
      .whereRaw("UPPER(COALESCE(status, 'PENDING')) = 'APPROVED'");
    if (category) {
      query = query.where({ category });
    }
    const rows = await query.orderBy('created_at', 'desc').limit(limit);
    return rows.map((r) => this._mapReport(r));
  }

  async getStatusCounts() {
    const db = await sqliteDb.ensureReady();
    const rows = await db('fraud_reports')
      .select(db.raw("UPPER(COALESCE(status, 'PENDING')) as status_norm"))
      .count('* as cnt')
      .groupBy('status_norm');
    const counts = { total: 0, pending: 0, approved: 0, rejected: 0 };
    for (const row of rows) {
      const n = Number(row.cnt || 0);
      counts.total += n;
      if (row.status_norm === 'PENDING') counts.pending += n;
      else if (row.status_norm === 'APPROVED') counts.approved += n;
      else if (row.status_norm === 'REJECTED') counts.rejected += n;
    }
    return counts;
  }

  _mapReport(row) {
    let parsedEvidence = row.evidence;
    if (typeof row.evidence === 'string') {
      try {
        parsedEvidence = JSON.parse(row.evidence);
      } catch {
        parsedEvidence = row.evidence;
      }
    }
    return {
      id: row.id,
      trackingId: row.tracking_id || null,
      entityId: row.entity_id || null,
      reporterId: row.reporter_id,
      targetHash: row.target_hash,
      targetType: row.target_type,
      bankCode: row.bank_code || null,
      category: row.category,
      description: row.description || null,
      evidence: parsedEvidence || null,
      evidenceUrl: row.evidence_url || null,
      province: row.province || null,
      status: String(row.status || 'PENDING').toUpperCase(),
      moderatorId: row.moderator_id || null,
      moderationNote: row.moderation_note || null,
      moderatedAt: row.moderated_at || null,
      confidence: Number(row.confidence) || 50,
      caseGroupId: row.case_group_id || null,
      linkedRole: row.linked_role || 'primary',
      maskedValue: row.masked_value || null,
      evidenceSummary: row.evidence_summary || null,
      sourceLabel: row.source_label || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at || row.created_at,
    };
  }
}

module.exports = new CommunityReportRepository();
