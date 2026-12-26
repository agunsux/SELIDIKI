// repositories/ThreatIntelRepository.js
/**
 * ThreatIntelRepository — High-throughput SQLite WAL storage & indexed lookup
 * for SELIDIKI v1.4 Free Threat-Intel Ingestion Hub.
 *
 * Reuses the canonical `entities` table with additive threat-intel metadata columns
 * (`source_type`, `source_name`, `normalized_name`, `normalized_domain`, `external_ref`, `last_seen_at`)
 * and logs every feed execution in `sync_runs`.
 *
 * Enforces strict DI: routes -> services -> repositories -> sqliteDb.
 */
const { v4: uuidv4 } = require('uuid');
const sqliteDb = require('./sqliteDb');

const CHUNK_SIZE = 400;

const SOURCE_CATALOG = Object.freeze([
  { source: 'ojk_satgas_pasti', label: 'OJK Satgas PASTI', sourceType: 'regulatory_list', scope: 'indonesia_local', commercialAllowed: true },
  { source: 'bappebti_illegal', label: 'Bappebti / Kemendag', sourceType: 'regulatory_list', scope: 'indonesia_local', commercialAllowed: true },
  { source: 'community', label: 'Laporan Komunitas', sourceType: 'community', scope: 'indonesia_local', commercialAllowed: true },
  { source: 'social_public_x', label: 'Laporan Publik X (≥3 Akun Unik)', sourceType: 'auto_extracted', scope: 'indonesia_local', commercialAllowed: true },
  { source: 'curated_seed', label: 'Kurasi Publik', sourceType: 'curated_seed', scope: 'indonesia_local', commercialAllowed: true },
  { source: 'phishtank', label: 'PhishTank Verified', sourceType: 'threat_feed', scope: 'global_threat_intel', commercialAllowed: true },
  { source: 'cert_pl_phishing', label: 'CERT.PL Warning List', sourceType: 'threat_feed', scope: 'global_threat_intel', commercialAllowed: true },
]);

const PROTECTED_COMMERCIAL_SOURCES = new Set([
  'ojk_satgas_pasti',
  'bappebti_illegal',
  'phishtank',
  'cert_pl_phishing',
  'community',
  'curated_seed',
  'social_public_x',
]);

const CATEGORY_LABELS = Object.freeze({
  phishing_url: 'Tautan Phishing',
  malware_url: 'URL Malware',
  phishing_apk: 'Phishing & .APK Berbahaya',
  threat_domain: 'Domain Ancaman Siber',
  pinjol_ilegal: 'Pinjol Ilegal (OJK)',
  investasi_ilegal: 'Investasi Ilegal (OJK)',
  gadai_ilegal: 'Pergadaian Ilegal (OJK)',
  pbk_ilegal: 'PBK / Trading Ilegal (Bappebti)',
  apk_malware: 'Lampiran APK Mencurigakan',
  phishing: 'Tautan Pengelabuan',
  dp_scam: 'Desakan Uang Muka (DP)',
  fake_cs: 'Layanan Pelanggan Palsu',
  marketplace_scam: 'Penipuan Marketplace',
  fake_investment: 'Investasi Mencurigakan',
  illegal_loan: 'Pinjaman Tidak Resmi',
  social_engineering: 'Rekayasa Sosial',
  cod_scam: 'Penipuan COD',
  romance_scam: 'Manipulasi Hubungan',
  other: 'Kategori Lainnya',
});

class ThreatIntelRepository {
  /**
   * Batch UPSERT deduplicated threat-intel records into `entities` inside chunked SQLite transactions.
   * Never downgrades an existing entity's higher risk_score or overwrites community approved_reports_count.
   *
   * @param {Array<{
   *   entityType: string,
   *   lookupHash: string,
   *   maskedDisplay: string,
   *   riskScore: number,
   *   primaryCategory: string,
   *   sourceType: string,
   *   sourceName: string,
   *   normalizedName?: string|null,
   *   normalizedDomain?: string|null,
   *   externalRef?: string|null,
   *   lastSeenAt?: string|null,
   * }>} records
   */
  async upsertThreatEntitiesBatch(records) {
    if (!Array.isArray(records) || records.length === 0) {
      return { ingested: 0, updated: 0, skipped: 0 };
    }

    const db = await sqliteDb.ensureReady();
    const now = new Date().toISOString();

    // Deduplicate in-memory by lookupHash before touching SQLite
    const dedupMap = new Map();
    for (const rec of records) {
      if (!rec?.lookupHash) continue;
      if (!dedupMap.has(rec.lookupHash)) {
        dedupMap.set(rec.lookupHash, rec);
      }
    }
    const uniqueRecords = Array.from(dedupMap.values());
    const inBatchSkipped = records.length - uniqueRecords.length;

    let ingested = 0;
    let updated = 0;

    for (let i = 0; i < uniqueRecords.length; i += CHUNK_SIZE) {
      const chunk = uniqueRecords.slice(i, i + CHUNK_SIZE);
      const hashes = chunk.map((r) => r.lookupHash);

      await db.transaction(async (trx) => {
        const existingRows = await trx('entities')
          .select('lookup_hash')
          .whereIn('lookup_hash', hashes);
        const existingSet = new Set(existingRows.map((row) => row.lookup_hash));

        const rowsToUpsert = chunk.map((rec) => {
          if (existingSet.has(rec.lookupHash)) {
            updated++;
          } else {
            ingested++;
          }
          const seenAt = rec.lastSeenAt || now;
          return {
            id: uuidv4(),
            entity_type: rec.entityType,
            lookup_hash: rec.lookupHash,
            bank_code: rec.bankCode || null,
            masked_display: String(rec.maskedDisplay || '').slice(0, 255),
            account_holder_name: null,
            name_validated: 0,
            risk_score: Math.max(0, Math.min(100, Number(rec.riskScore) || 0)),
            approved_reports_count: 0,
            primary_category: rec.primaryCategory || 'other',
            source_type: rec.sourceType || 'threat_feed',
            source_name: rec.sourceName || 'unknown',
            normalized_name: rec.normalizedName ? String(rec.normalizedName).slice(0, 255) : null,
            normalized_domain: rec.normalizedDomain ? String(rec.normalizedDomain).slice(0, 255) : null,
            external_ref: rec.externalRef ? String(rec.externalRef).slice(0, 2048) : null,
            last_seen_at: seenAt,
            first_reported_at: seenAt,
            last_reported_at: seenAt,
            created_at: now,
            updated_at: now,
          };
        });

        // SQLite supports multi-row INSERT ... ON CONFLICT(lookup_hash) DO UPDATE (batch <= 50 rows to stay well below SQLITE_MAX_VARIABLE_NUMBER)
        const SQL_BATCH = 45;
        for (let j = 0; j < rowsToUpsert.length; j += SQL_BATCH) {
          const batch = rowsToUpsert.slice(j, j + SQL_BATCH);
          await trx('entities')
            .insert(batch)
            .onConflict('lookup_hash')
            .merge({
              masked_display: trx.raw('excluded.masked_display'),
              risk_score: trx.raw('MAX(entities.risk_score, excluded.risk_score)'),
              primary_category: trx.raw('COALESCE(excluded.primary_category, entities.primary_category)'),
              source_type: trx.raw('excluded.source_type'),
              source_name: trx.raw('excluded.source_name'),
              normalized_name: trx.raw('COALESCE(excluded.normalized_name, entities.normalized_name)'),
              normalized_domain: trx.raw('COALESCE(excluded.normalized_domain, entities.normalized_domain)'),
              external_ref: trx.raw('COALESCE(excluded.external_ref, entities.external_ref)'),
              last_seen_at: trx.raw('excluded.last_seen_at'),
              last_reported_at: trx.raw('excluded.last_reported_at'),
              updated_at: trx.raw('excluded.updated_at'),
            })
            .whereRaw("(entities.source_type != 'regulatory_list' OR excluded.source_type = 'regulatory_list') AND (excluded.source_name != 'hagezi_tif' OR entities.source_name = 'hagezi_tif')");
        }
      });
    }

    return { ingested, updated, skipped: inBatchSkipped };
  }

  /**
   * Prune oldest threat_feed rows for a given source if total exceeds maxActivePerSource,
   * ensuring SQLite remains compact (<100 MB) and fast on 2 GB RAM VPS.
   */
  async pruneSourceExcess(sourceName, maxActive) {
    if (!maxActive || maxActive <= 0) return 0;
    const db = await sqliteDb.ensureReady();
    const countRow = await db('entities')
      .where({ source_name: sourceName, source_type: 'threat_feed' })
      .count('* as cnt')
      .first();
    const total = Number(countRow?.cnt || 0);
    if (total <= maxActive) return 0;

    const excess = total - maxActive;
    const staleIds = await db('entities')
      .select('id')
      .where({ source_name: sourceName, source_type: 'threat_feed', approved_reports_count: 0 })
      .orderBy('last_seen_at', 'asc')
      .limit(excess);

    if (staleIds.length === 0) return 0;
    const ids = staleIds.map((r) => r.id);
    let deleted = 0;
    for (let i = 0; i < ids.length; i += 400) {
      deleted += await db('entities').whereIn('id', ids.slice(i, i + 400)).del();
    }
    return deleted;
  }

  async getSourceCounts() {
    const db = await sqliteDb.ensureReady();
    const rows = await db('entities')
      .select(db.raw("COALESCE(source_name, 'community') as source_name"))
      .count('* as cnt')
      .groupBy('source_name')
      .orderBy('cnt', 'desc');
    return Object.fromEntries(rows.map((r) => [String(r.source_name), Number(r.cnt || 0)]));
  }

  /**
   * Idempotently purge non-commercial threat-feed rows while strictly protecting
   * regulatory lists, community records, reports, and verified entities.
   */
  async purgeNonCommercialSources(sourceNames = [], { dryRun = false } = {}) {
    const targets = [...new Set(sourceNames.map((s) => String(s || '').trim()).filter(Boolean))];
    for (const s of targets) {
      if (PROTECTED_COMMERCIAL_SOURCES.has(s)) {
        throw new Error(`Refusing to purge protected commercial-safe source: ${s}`);
      }
    }
    if (targets.length === 0) {
      return { dryRun, purgedEntities: 0, purgedSyncRuns: 0, purgedRiskRows: 0, beforeCounts: {}, afterCounts: {} };
    }

    const db = await sqliteDb.ensureReady();
    const beforeCounts = await this.getSourceCounts();

    const entityIdsRows = await db('entities')
      .select('id', 'source_name')
      .whereIn('source_name', targets)
      .andWhere('approved_reports_count', 0)
      .whereNot('source_type', 'regulatory_list');

    // Double safety: never remove any entity referenced by fraud_reports or disputes
    let protectedRefIds = new Set();
    const candidateIds = entityIdsRows.map((r) => r.id);
    if (candidateIds.length > 0) {
      const reportRefs = [];
      for (let i = 0; i < candidateIds.length; i += 400) {
        const slice = candidateIds.slice(i, i + 400);
        const rRows = await db('fraud_reports').select('entity_id').whereIn('entity_id', slice).catch(() => []);
        const dRows = await db('disputes').select('entity_id').whereIn('entity_id', slice).catch(() => []);
        for (const x of [...rRows, ...dRows]) {
          if (x?.entity_id) reportRefs.push(x.entity_id);
        }
      }
      protectedRefIds = new Set(reportRefs);
    }

    const deletableIds = candidateIds.filter((id) => !protectedRefIds.has(id));
    const syncRunCountRow = await db('sync_runs').whereIn('source_name', targets).count('* as cnt').first();
    const plannedSyncRuns = Number(syncRunCountRow?.cnt || 0);

    if (dryRun) {
      const targetCounts = {};
      for (const t of targets) targetCounts[t] = beforeCounts[t] || 0;
      return {
        dryRun: true,
        targets,
        plannedEntitiesToDelete: deletableIds.length,
        protectedReferencedSkipped: protectedRefIds.size,
        plannedSyncRunsToDelete: plannedSyncRuns,
        beforeCounts,
        targetCounts,
        afterCounts: beforeCounts,
      };
    }

    let purgedRiskRows = 0;
    let purgedEntities = 0;
    let purgedSyncRuns = 0;

    await db.transaction(async (trx) => {
      for (let i = 0; i < deletableIds.length; i += 400) {
        const slice = deletableIds.slice(i, i + 400);
        purgedRiskRows += await trx('risk_scores').whereIn('entity_id', slice).del().catch(() => 0);
        purgedRiskRows += await trx('risk_score_history').whereIn('entity_id', slice).del().catch(() => 0);
        purgedEntities += await trx('entities').whereIn('id', slice).del();
      }
      purgedSyncRuns = await trx('sync_runs').whereIn('source_name', targets).del();
    });

    const afterCounts = await this.getSourceCounts();
    return {
      dryRun: false,
      targets,
      purgedEntities,
      protectedReferencedSkipped: protectedRefIds.size,
      purgedRiskRows,
      purgedSyncRuns,
      beforeCounts,
      afterCounts,
    };
  }

  async vacuumAndCheckpoint() {
    const db = await sqliteDb.ensureReady();
    await db.raw('PRAGMA wal_checkpoint(TRUNCATE);');
    await db.raw('VACUUM;');
    const qc = await db.raw('PRAGMA quick_check;');
    return { quickCheck: Array.isArray(qc) ? qc[0] : qc };
  }

  async recordSyncRun({
    sourceName,
    sourceLabel,
    feedUrl = null,
    status,
    recordsFetched = 0,
    recordsIngested = 0,
    recordsUpdated = 0,
    recordsSkipped = 0,
    durationMs = 0,
    errorMessage = null,
    startedAt,
    finishedAt = new Date().toISOString(),
  }) {
    const db = await sqliteDb.ensureReady();
    const row = {
      id: uuidv4(),
      source_name: sourceName,
      source_label: sourceLabel,
      feed_url: feedUrl,
      status,
      records_fetched: Number(recordsFetched) || 0,
      records_ingested: Number(recordsIngested) || 0,
      records_updated: Number(recordsUpdated) || 0,
      records_skipped: Number(recordsSkipped) || 0,
      duration_ms: Number(durationMs) || 0,
      error_message: errorMessage ? String(errorMessage).slice(0, 500) : null,
      started_at: startedAt || finishedAt,
      finished_at: finishedAt,
    };
    await db('sync_runs').insert(row);
    return row;
  }

  async getLatestSyncRunsBySource() {
    const db = await sqliteDb.ensureReady();
    const rows = await db('sync_runs')
      .select('*')
      .orderBy('finished_at', 'desc')
      .limit(100);

    const latestBySource = new Map();
    for (const row of rows) {
      if (!latestBySource.has(row.source_name)) {
        latestBySource.set(row.source_name, row);
      }
    }
    return latestBySource;
  }

  /**
   * Indexed lookup for a URL or domain (<20ms).
   * Matches exact canonical URL hash first, then exact normalized_domain matches.
   */
  async findByUrlOrDomain({ lookupHash, domain, limit = 5 }) {
    const db = await sqliteDb.ensureReady();
    const matches = [];
    const seenIds = new Set();

    if (lookupHash) {
      const exact = await db('entities').where({ lookup_hash: lookupHash }).first();
      if (exact) {
        seenIds.add(exact.id);
        matches.push(this._mapThreatEntity(exact));
      }
    }

    if (domain && matches.length < limit) {
      const cleanDomain = String(domain).toLowerCase().trim();
      const domainRows = await db('entities')
        .where({ normalized_domain: cleanDomain })
        .orderBy('risk_score', 'desc')
        .limit(limit);
      for (const row of domainRows) {
        if (!seenIds.has(row.id) && matches.length < limit) {
          seenIds.add(row.id);
          matches.push(this._mapThreatEntity(row));
        }
      }

      // Also check parent registrable domain if subdomain was provided (e.g. www.evil.shop -> evil.shop)
      if (matches.length === 0 && cleanDomain.startsWith('www.')) {
        const apex = cleanDomain.slice(4);
        const apexRows = await db('entities')
          .where({ normalized_domain: apex })
          .orderBy('risk_score', 'desc')
          .limit(limit);
        for (const row of apexRows) {
          if (!seenIds.has(row.id) && matches.length < limit) {
            seenIds.add(row.id);
            matches.push(this._mapThreatEntity(row));
          }
        }
      }
    }

    return matches;
  }

  /**
   * Fast indexed exact + partial search for illegal financial entities (OJK Satgas PASTI).
   */
  async searchIllegalEntitiesByName(normalizedName, { limit = 10 } = {}) {
    const clean = String(normalizedName || '').trim().toLowerCase();
    if (clean.length < 2) return [];
    const db = await sqliteDb.ensureReady();

    // 1. Exact match first
    const exactRows = await db('entities')
      .where({ entity_type: 'ILLEGAL_ENTITY', normalized_name: clean })
      .orderBy('risk_score', 'desc')
      .limit(limit);

    const results = exactRows.map((row) => ({ ...this._mapThreatEntity(row), matchQuality: 'EXACT' }));
    const seenIds = new Set(results.map((r) => r.id));

    // 2. Prefix & substring match (e.g. "dana siap" matches "dana siap pinjaman uang tunai")
    if (results.length < limit) {
      const escaped = clean.replace(/[%_\\]/g, '\\$&');
      const partialRows = await db('entities')
        .where({ entity_type: 'ILLEGAL_ENTITY' })
        .andWhere(function () {
          this.whereRaw("normalized_name LIKE ? ESCAPE '\\'", [`%${escaped}%`]);
        })
        .orderBy('risk_score', 'desc')
        .limit(limit * 2);

      for (const row of partialRows) {
        if (!seenIds.has(row.id) && results.length < limit) {
          seenIds.add(row.id);
          results.push({ ...this._mapThreatEntity(row), matchQuality: 'PARTIAL' });
        }
      }
    }

    return results;
  }

  /**
   * Match any illegal entity name mentioned inside a longer chat message (exact word-boundary scan
   * over indexed OJK entity list, bounded cleanly because OJK list is compact).
   */
  async listIllegalEntityIndex(limit = 2000) {
    const db = await sqliteDb.ensureReady();
    const rows = await db('entities')
      .select('id', 'masked_display', 'normalized_name', 'primary_category', 'source_name', 'source_type', 'risk_score', 'external_ref', 'last_seen_at')
      .where({ entity_type: 'ILLEGAL_ENTITY' })
      .whereNotNull('normalized_name')
      .limit(limit);
    return rows.map((row) => this._mapThreatEntity(row));
  }

  /**
   * Aggregate 100% live public statistics from SQLite for GET /api/v1/stats/public.
   * Zero PII, zero hardcoded counts.
   */
  async getPublicStats() {
    const db = await sqliteDb.ensureReady();

    const [
      typeRows,
      sourceRows,
      categoryRows,
      reportsCountRow,
      signalsCountRow,
      latestEntityRow,
      latestSyncRuns,
    ] = await Promise.all([
      db('entities').select('entity_type').count('* as cnt').groupBy('entity_type'),
      db('entities')
        .select(db.raw("COALESCE(source_name, 'community') as src"))
        .count('* as cnt')
        .max('updated_at as last_updated')
        .groupBy('src'),
      db('entities')
        .select(db.raw("COALESCE(primary_category, 'other') as cat"))
        .count('* as cnt')
        .whereNotNull('primary_category')
        .groupBy('cat')
        .orderBy('cnt', 'desc')
        .limit(6),
      db('fraud_reports')
        .whereRaw("UPPER(COALESCE(status, 'PENDING')) != 'REJECTED'")
        .count('* as cnt')
        .first(),
      db('fraud_signals')
        .whereNot('signal_type', 'CLEAN_TEXT')
        .count('* as cnt')
        .first(),
      db('entities').max('updated_at as max_updated').first(),
      this.getLatestSyncRunsBySource(),
    ]);

    const byType = {
      url_domain: 0,
      illegal_entity: 0,
      phone: 0,
      bank_account: 0,
      message_pattern: Number(signalsCountRow?.cnt || 0),
    };

    let entityTotal = 0;
    for (const row of typeRows) {
      const cnt = Number(row.cnt || 0);
      entityTotal += cnt;
      const t = String(row.entity_type || '').toUpperCase();
      if (t === 'URL_DOMAIN' || t === 'URL' || t === 'DOMAIN') byType.url_domain += cnt;
      else if (t === 'ILLEGAL_ENTITY') byType.illegal_entity += cnt;
      else if (t === 'PHONE') byType.phone += cnt;
      else if (t === 'BANK_ACCOUNT') byType.bank_account += cnt;
    }

    const sourceCountMap = new Map();
    const sourceUpdatedMap = new Map();
    for (const row of sourceRows) {
      sourceCountMap.set(String(row.src), Number(row.cnt || 0));
      if (row.last_updated) sourceUpdatedMap.set(String(row.src), row.last_updated);
    }

    let latestTimestamp = latestEntityRow?.max_updated || null;
    const bySource = SOURCE_CATALOG.map((meta) => {
      const syncRun = latestSyncRuns.get(meta.source);
      const lastSynced = syncRun?.finished_at || sourceUpdatedMap.get(meta.source) || null;
      if (lastSynced && (!latestTimestamp || lastSynced > latestTimestamp)) {
        latestTimestamp = lastSynced;
      }
      const count = sourceCountMap.get(meta.source) || 0;
      const status = syncRun?.status || (count > 0 ? 'ACTIVE' : 'IDLE');
      return {
        source: meta.source,
        label: meta.label,
        source_type: meta.sourceType,
        scope: meta.scope,
        count,
        last_synced_at: lastSynced,
        status,
      };
    });

    // Include any extra dynamic sources if present in entities
    for (const [src, cnt] of sourceCountMap.entries()) {
      if (!SOURCE_CATALOG.some((s) => s.source === src) && cnt > 0) {
        bySource.push({
          source: src,
          label: src,
          source_type: 'threat_feed',
          scope: 'global_threat_intel',
          count: cnt,
          last_synced_at: sourceUpdatedMap.get(src) || null,
          status: 'ACTIVE',
        });
      }
    }

    const indonesiaLocalSources = bySource.filter((s) => s.scope === 'indonesia_local');
    const globalThreatSources = bySource.filter((s) => s.scope === 'global_threat_intel');
    const byScope = {
      indonesia_local: {
        label: 'Data Lokal & Resmi Indonesia',
        total: indonesiaLocalSources.reduce((sum, s) => sum + s.count, 0),
        ojk_satgas_pasti: sourceCountMap.get('ojk_satgas_pasti') || 0,
        bappebti_illegal: sourceCountMap.get('bappebti_illegal') || 0,
        community: sourceCountMap.get('community') || 0,
        social_public_x: sourceCountMap.get('social_public_x') || 0,
        curated_seed: sourceCountMap.get('curated_seed') || 0,
        sources: indonesiaLocalSources,
      },
      global_threat_intel: {
        label: 'Indikator Ancaman Global',
        total: globalThreatSources.reduce((sum, s) => sum + s.count, 0),
        phishtank: sourceCountMap.get('phishtank') || 0,
        cert_pl_phishing: sourceCountMap.get('cert_pl_phishing') || 0,
        sources: globalThreatSources,
      },
    };

    const totalIndicators = entityTotal + byType.message_pattern;
    const denominator = Math.max(1, entityTotal);
    const topCategories = categoryRows.map((row) => {
      const category = String(row.cat || 'other');
      const count = Number(row.cnt || 0);
      return {
        category,
        label: CATEGORY_LABELS[category] || category,
        count,
        percentage: Number(((count / denominator) * 100).toFixed(1)),
      };
    });

    return {
      total_indicators: totalIndicators,
      total_entities: entityTotal,
      total_community_reports: Number(reportsCountRow?.cnt || 0),
      by_type: byType,
      by_source: bySource,
      by_scope: byScope,
      top_categories: topCategories,
      last_updated_at: latestTimestamp,
    };
  }

  _mapThreatEntity(row) {
    return {
      id: row.id,
      entityType: row.entity_type,
      lookupHash: row.lookup_hash,
      maskedDisplay: row.masked_display,
      normalizedName: row.normalized_name || null,
      normalizedDomain: row.normalized_domain || null,
      riskScore: Number(row.risk_score) || 0,
      approvedReportsCount: Number(row.approved_reports_count) || 0,
      primaryCategory: row.primary_category || null,
      sourceType: row.source_type || 'community',
      sourceName: row.source_name || 'community',
      externalRef: row.external_ref || null,
      lastSeenAt: row.last_seen_at || row.updated_at || null,
    };
  }
}

ThreatIntelRepository.SOURCE_CATALOG = SOURCE_CATALOG;
ThreatIntelRepository.CATEGORY_LABELS = CATEGORY_LABELS;

module.exports = new ThreatIntelRepository();
