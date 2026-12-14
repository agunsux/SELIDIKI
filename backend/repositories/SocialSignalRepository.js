'use strict';

/**
 * SocialSignalRepository — SQLite persistence for anti-defamation social signal staging,
 * threshold-gated promotion (>= 3 distinct authors), telco phone recency decay,
 * and monthly maintenance run logs.
 *
 * Strictly stores hashed identifiers and masked displays only (ZERO raw PII, ZERO raw tweets).
 */
const { v4: uuidv4 } = require('uuid');
const sqliteDb = require('./sqliteDb');

const HINT_TO_CATEGORY = Object.freeze({
  penipuan_belanja: 'marketplace_scam',
  investasi: 'fake_investment',
  pinjol: 'illegal_loan',
  lainnya: 'social_engineering',
});

class SocialSignalRepository {
  async stageSignalsBatch(rows) {
    if (!Array.isArray(rows) || rows.length === 0) {
      return { stagedCount: 0, skippedCount: 0 };
    }
    const db = await sqliteDb.ensureReady();
    const now = new Date().toISOString();

    // Deduplicate in-memory on unique triple (entity_type, entity_hash, author_hash)
    const unique = new Map();
    for (const row of rows) {
      const key = `${row.entityType}|${row.entityHash}|${row.authorHash}`;
      if (!unique.has(key)) unique.set(key, row);
    }
    const uniqueList = [...unique.values()];
    const inBatchDupes = rows.length - uniqueList.length;

    let stagedCount = 0;
    let existingSkipped = 0;

    await db.transaction(async (trx) => {
      for (const item of uniqueList) {
        const exists = await trx('social_signal_staging')
          .where({
            entity_type: item.entityType,
            entity_hash: item.entityHash,
            author_hash: item.authorHash,
          })
          .first('id');
        if (exists) {
          existingSkipped++;
          continue;
        }
        await trx('social_signal_staging').insert({
          id: uuidv4(),
          entity_type: item.entityType,
          entity_hash: item.entityHash,
          bank_code: item.bankCode || null,
          masked_display: String(item.maskedDisplay || '').slice(0, 128),
          author_hash: item.authorHash,
          scam_hint: item.scamHint || 'lainnya',
          seen_at: item.seenAt || now,
          source_provider: item.sourceProvider || 'unknown',
          created_at: now,
        });
        stagedCount++;
      }
    });

    return { stagedCount, skippedCount: inBatchDupes + existingSkipped };
  }

  async countPromotedInMonth(monthPrefix) {
    const db = await sqliteDb.ensureReady();
    const row = await db('entities')
      .where({ source_name: 'social_public_x' })
      .andWhere('created_at', 'like', `${monthPrefix}%`)
      .count('* as cnt')
      .first();
    return Number(row?.cnt || 0);
  }

  async findPromotionCandidates({ minDistinctAuthors = 3, windowDays = 90, limit = 500, nowIso = new Date().toISOString() } = {}) {
    if (limit <= 0) return [];
    const db = await sqliteDb.ensureReady();
    const cutoffIso = new Date(Date.parse(nowIso) - windowDays * 24 * 60 * 60 * 1000).toISOString();

    const rows = await db('social_signal_staging')
      .select('entity_type', 'entity_hash')
      .max('bank_code as bank_code')
      .max('masked_display as masked_display')
      .max('scam_hint as scam_hint')
      .max('seen_at as latest_seen_at')
      .min('seen_at as first_seen_at')
      .countDistinct('author_hash as distinct_authors')
      .where('seen_at', '>=', cutoffIso)
      .groupBy('entity_type', 'entity_hash')
      .havingRaw('COUNT(DISTINCT author_hash) >= ?', [minDistinctAuthors])
      .orderBy('distinct_authors', 'desc')
      .limit(limit);

    return rows.map((r) => ({
      entityType: r.entity_type,
      entityHash: r.entity_hash,
      bankCode: r.bank_code || null,
      maskedDisplay: r.masked_display,
      scamHint: r.scam_hint || 'lainnya',
      distinctAuthors: Number(r.distinct_authors || 0),
      firstSeenAt: r.first_seen_at || nowIso,
      latestSeenAt: r.latest_seen_at || nowIso,
    }));
  }

  async promoteCandidatesToEntities(candidates, { nowIso = new Date().toISOString(), initialRiskScore = 30 } = {}) {
    if (!Array.isArray(candidates) || candidates.length === 0) {
      return { promotedCount: 0, refreshedCount: 0 };
    }
    const db = await sqliteDb.ensureReady();
    const clampedScore = Math.max(10, Math.min(39, Number(initialRiskScore) || 30));

    let promotedCount = 0;
    let refreshedCount = 0;

    await db.transaction(async (trx) => {
      for (const c of candidates) {
        const canonicalType = c.entityType === 'bank_account' ? 'BANK_ACCOUNT' : 'PHONE';
        const category = HINT_TO_CATEGORY[c.scamHint] || 'social_engineering';
        const existing = await trx('entities').where({ lookup_hash: c.entityHash }).first();

        if (!existing) {
          await trx('entities').insert({
            id: uuidv4(),
            entity_type: canonicalType,
            lookup_hash: c.entityHash,
            bank_code: canonicalType === 'BANK_ACCOUNT' ? c.bankCode : null,
            masked_display: c.maskedDisplay,
            account_holder_name: null,
            name_validated: 0,
            risk_score: clampedScore,
            approved_reports_count: 0,
            primary_category: category,
            source_type: 'auto_extracted',
            source_name: 'social_public_x',
            normalized_name: null,
            normalized_domain: null,
            external_ref: `social_public_x:distinct_authors>=${c.distinctAuthors}`,
            last_seen_at: c.latestSeenAt || nowIso,
            recency_decayed: 0,
            first_reported_at: c.firstSeenAt || nowIso,
            last_reported_at: c.latestSeenAt || nowIso,
            created_at: nowIso,
            updated_at: nowIso,
          });
          promotedCount++;
        } else if (existing.source_name === 'social_public_x' || existing.source_type === 'auto_extracted') {
          const nextScore = existing.recency_decayed ? clampedScore : Math.max(Number(existing.risk_score) || 0, clampedScore);
          await trx('entities')
            .where({ id: existing.id })
            .update({
              risk_score: Math.min(39, nextScore),
              recency_decayed: 0,
              last_seen_at: c.latestSeenAt || nowIso,
              last_reported_at: c.latestSeenAt || nowIso,
              external_ref: `social_public_x:distinct_authors>=${c.distinctAuthors}`,
              updated_at: nowIso,
            });
          refreshedCount++;
        }
      }
    });

    return { promotedCount, refreshedCount };
  }

  /**
   * Decay phone indicators from auto-extracted / social_public_x sources with no fresh reports > staleDays (180d)
   * so recycled prepaid telco numbers never haunt new owners permanently.
   */
  async decayStalePhones({ staleDays = 180, nowIso = new Date().toISOString() } = {}) {
    const db = await sqliteDb.ensureReady();
    const cutoffIso = new Date(Date.parse(nowIso) - staleDays * 24 * 60 * 60 * 1000).toISOString();

    const staleRows = await db('entities')
      .select('id')
      .where({ entity_type: 'PHONE', approved_reports_count: 0, recency_decayed: 0 })
      .andWhere(function () {
        this.where('source_name', 'social_public_x').orWhere('source_type', 'auto_extracted');
      })
      .andWhereRaw('COALESCE(last_seen_at, last_reported_at, updated_at) < ?', [cutoffIso]);

    if (!staleRows.length) return 0;
    const ids = staleRows.map((r) => r.id);
    let decayed = 0;
    for (let i = 0; i < ids.length; i += 400) {
      decayed += await db('entities')
        .whereIn('id', ids.slice(i, i + 400))
        .update({
          risk_score: 0,
          recency_decayed: 1,
          updated_at: nowIso,
        });
    }
    return decayed;
  }

  /**
   * Prune staging rows older than maxAgeDays (120d) whose entity has not reached minDistinctAuthors.
   */
  async pruneOldStaging({ maxAgeDays = 120, minDistinctAuthors = 3, nowIso = new Date().toISOString() } = {}) {
    const db = await sqliteDb.ensureReady();
    const cutoffIso = new Date(Date.parse(nowIso) - maxAgeDays * 24 * 60 * 60 * 1000).toISOString();

    const belowThreshold = await db('social_signal_staging')
      .select('entity_type', 'entity_hash')
      .groupBy('entity_type', 'entity_hash')
      .havingRaw('COUNT(DISTINCT author_hash) < ?', [minDistinctAuthors]);

    if (!belowThreshold.length) return 0;

    let deleted = 0;
    await db.transaction(async (trx) => {
      for (const item of belowThreshold) {
        deleted += await trx('social_signal_staging')
          .where({ entity_type: item.entity_type, entity_hash: item.entity_hash })
          .andWhere('seen_at', '<', cutoffIso)
          .del();
      }
    });
    return deleted;
  }

  async recordMaintenanceRun({
    runAt = new Date().toISOString(),
    provider = 'monthly_scheduler',
    tweetsScanned = 0,
    signalsStaged = 0,
    entitiesPromoted = 0,
    phonesDecayed = 0,
    feedsSynced = 0,
    status = 'SUCCESS',
    notes = null,
  }) {
    const db = await sqliteDb.ensureReady();
    const record = {
      id: uuidv4(),
      run_at: runAt,
      provider: String(provider || 'none').slice(0, 64),
      tweets_scanned: Number(tweetsScanned) || 0,
      signals_staged: Number(signalsStaged) || 0,
      entities_promoted: Number(entitiesPromoted) || 0,
      phones_decayed: Number(phonesDecayed) || 0,
      feeds_synced: Number(feedsSynced) || 0,
      status: String(status || 'SUCCESS').slice(0, 32),
      notes: notes ? String(notes).slice(0, 1000) : null,
    };
    await db('monthly_maintenance_runs').insert(record);
    return record;
  }

  async getAutomationSummary() {
    const db = await sqliteDb.ensureReady();
    const [
      stagingRowsRow,
      stagingDistinctRow,
      promotedActiveRow,
      phonesDecayedRow,
      recentRuns,
    ] = await Promise.all([
      db('social_signal_staging').count('* as cnt').first(),
      db('social_signal_staging').countDistinct('entity_hash as cnt').first(),
      db('entities')
        .where({ source_name: 'social_public_x', recency_decayed: 0 })
        .count('* as cnt')
        .first(),
      db('entities')
        .where({ entity_type: 'PHONE', recency_decayed: 1 })
        .count('* as cnt')
        .first(),
      db('monthly_maintenance_runs').select('*').orderBy('run_at', 'desc').limit(5),
    ]);

    return {
      stagingRows: Number(stagingRowsRow?.cnt || 0),
      stagingCandidates: Number(stagingDistinctRow?.cnt || 0),
      promotedActive: Number(promotedActiveRow?.cnt || 0),
      phonesDecayed: Number(phonesDecayedRow?.cnt || 0),
      latestRun: recentRuns[0] || null,
      recentRuns,
    };
  }
}

module.exports = new SocialSignalRepository();
