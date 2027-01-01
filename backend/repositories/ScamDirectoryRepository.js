// repositories/ScamDirectoryRepository.js
/**
 * ScamDirectoryRepository — Read-only public curated scam directory queries.
 *
 * Strictly returns ONLY:
 *  - Regulatory / threat-intel entries (source_type IN ('regulatory_list', 'threat_feed')), OR
 *  - Community-verified entities (approved_reports_count > 0)
 *
 * Never exposes PENDING/REJECTED community reports, reporter IDs, NIK/KTP, or raw phone/account values.
 */
const sqliteDb = require('./sqliteDb');

const TYPE_MAP = Object.freeze({
  bank_account: 'BANK_ACCOUNT',
  phone: 'PHONE',
  url_domain: 'URL_DOMAIN',
  illegal_entity: 'ILLEGAL_ENTITY',
});

const PUBLIC_WHERE = "(source_type IN ('regulatory_list', 'threat_feed') OR approved_reports_count > 0)";

class ScamDirectoryRepository {
  async queryDirectory({
    type = 'all',
    category = '',
    exactLookupHash = null,
    textQuery = '',
    limit = 20,
    offset = 0,
    now = new Date(),
  } = {}) {
    const db = await sqliteDb.ensureReady();
    const safeLimit = Math.min(Math.max(Number.parseInt(String(limit), 10) || 20, 1), 50);
    const safeOffset = Math.max(Number.parseInt(String(offset), 10) || 0, 0);
    const cleanType = String(type || 'all').trim().toLowerCase();
    const dbEntityType = TYPE_MAP[cleanType] || null;
    const cleanCategory = String(category || '').trim().toLowerCase();
    const cleanText = String(textQuery || '').trim().toLowerCase();

    // Base counts across all public-eligible entries (for directory tab badges)
    const countRows = await db('entities')
      .select('entity_type')
      .count('* as cnt')
      .whereRaw(PUBLIC_WHERE)
      .groupBy('entity_type');

    const countsByType = {
      all: 0,
      bank_account: 0,
      phone: 0,
      url_domain: 0,
      illegal_entity: 0,
    };
    for (const r of countRows) {
      const cnt = Number(r.cnt || 0);
      countsByType.all += cnt;
      const t = String(r.entity_type || '').toUpperCase();
      if (t === 'BANK_ACCOUNT') countsByType.bank_account = cnt;
      else if (t === 'PHONE') countsByType.phone = cnt;
      else if (t === 'URL_DOMAIN') countsByType.url_domain = cnt;
      else if (t === 'ILLEGAL_ENTITY') countsByType.illegal_entity = cnt;
    }

    const applyFilters = (qb) => {
      qb.whereRaw(PUBLIC_WHERE);
      if (dbEntityType) {
        qb.where('entity_type', dbEntityType);
      }
      if (cleanCategory && cleanCategory !== 'all') {
        qb.whereRaw('LOWER(COALESCE(primary_category, \'\')) = ?', [cleanCategory]);
      }
      if (exactLookupHash) {
        qb.where('lookup_hash', exactLookupHash);
      } else if (cleanText) {
        // Security & UU PDP: never permit partial substring probing on PHONE/BANK_ACCOUNT.
        // Text search only matches non-PII URL_DOMAIN and ILLEGAL_ENTITY names/domains.
        const escaped = `%${cleanText.replace(/[%_\\]/g, '\\$&')}%`;
        qb.whereIn('entity_type', ['URL_DOMAIN', 'ILLEGAL_ENTITY']).andWhere(function () {
          this.whereRaw("LOWER(COALESCE(normalized_name, '')) LIKE ? ESCAPE '\\'", [escaped])
            .orWhereRaw("LOWER(COALESCE(normalized_domain, '')) LIKE ? ESCAPE '\\'", [escaped])
            .orWhereRaw("LOWER(COALESCE(masked_display, '')) LIKE ? ESCAPE '\\'", [escaped]);
        });
      }
      return qb;
    };

    const totalRow = await applyFilters(db('entities').count('* as cnt')).first();
    const total = Number(totalRow?.cnt || 0);

    const rows = await applyFilters(
      db('entities').select(
        'id',
        'entity_type',
        'bank_code',
        'masked_display',
        'masked_value',
        'risk_score',
        'approved_reports_count',
        'primary_category',
        'source_type',
        'source_name',
        'external_ref',
        'case_group_id',
        'curated_label',
        'last_seen_at',
        'last_reported_at',
        'updated_at'
      )
    )
      // Prioritize Indonesian community/regulatory entries when viewing "all"
      .orderByRaw(
        "CASE WHEN entity_type IN ('BANK_ACCOUNT','PHONE') THEN 0 WHEN source_type = 'regulatory_list' THEN 1 ELSE 2 END ASC"
      )
      .orderBy([{ column: 'updated_at', order: 'desc' }, { column: 'approved_reports_count', order: 'desc' }])
      .limit(safeLimit)
      .offset(safeOffset);

    if (rows.length === 0) {
      return { total, countsByType, items: [] };
    }

    const entityIds = rows.map((r) => r.id);
    const cutoff24h = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();

    // Velocity 24h (approved reports only — zero pending leakage)
    const velocityRows = await db('fraud_reports')
      .select('entity_id')
      .count('* as cnt')
      .whereIn('entity_id', entityIds)
      .whereRaw("UPPER(COALESCE(status, 'PENDING')) = 'APPROVED'")
      .where('created_at', '>=', cutoff24h)
      .groupBy('entity_id');
    const velocityMap = new Map(velocityRows.map((r) => [r.entity_id, Number(r.cnt || 0)]));

    // Linked entity counts via shared case_group_id (approved reports + entity case_group_id)
    const groupRows = await db('fraud_reports')
      .select('entity_id', 'case_group_id')
      .whereIn('entity_id', entityIds)
      .whereNotNull('case_group_id')
      .whereRaw("UPPER(COALESCE(status, 'PENDING')) = 'APPROVED'");

    const entityToGroups = new Map();
    const allGroupIds = new Set();
    for (const r of rows) {
      if (r.case_group_id) {
        allGroupIds.add(r.case_group_id);
        const set = entityToGroups.get(r.id) || new Set();
        set.add(r.case_group_id);
        entityToGroups.set(r.id, set);
      }
    }
    for (const g of groupRows) {
      if (!g.case_group_id) continue;
      allGroupIds.add(g.case_group_id);
      const set = entityToGroups.get(g.entity_id) || new Set();
      set.add(g.case_group_id);
      entityToGroups.set(g.entity_id, set);
    }

    const groupLinkedTypesMap = new Map();
    if (allGroupIds.size > 0) {
      const members = await db('fraud_reports')
        .select('case_group_id', 'entity_id', 'target_type')
        .whereIn('case_group_id', Array.from(allGroupIds))
        .whereRaw("UPPER(COALESCE(status, 'PENDING')) = 'APPROVED'");
      for (const m of members) {
        const entry = groupLinkedTypesMap.get(m.case_group_id) || { entityIds: new Set(), types: new Set() };
        entry.entityIds.add(m.entity_id);
        entry.types.add(String(m.target_type || '').toUpperCase());
        groupLinkedTypesMap.set(m.case_group_id, entry);
      }
    }

    const items = rows.map((row) => {
      const groups = entityToGroups.get(row.id) || new Set();
      const linkedPeerIds = new Set();
      const linkedPeerTypes = new Set();
      for (const gid of groups) {
        const info = groupLinkedTypesMap.get(gid);
        if (!info) continue;
        for (const eid of info.entityIds) {
          if (eid !== row.id) linkedPeerIds.add(eid);
        }
        for (const tp of info.types) {
          if (tp && tp !== String(row.entity_type || '').toUpperCase()) linkedPeerTypes.add(tp);
        }
      }

      return {
        ...row,
        velocity24h: velocityMap.get(row.id) || 0,
        linkedEntitiesCount: linkedPeerIds.size,
        linkedEntityTypes: Array.from(linkedPeerTypes),
      };
    });

    return { total, countsByType, items };
  }
}

module.exports = new ScamDirectoryRepository();
