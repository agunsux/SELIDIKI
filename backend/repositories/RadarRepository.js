// repositories/RadarRepository.js
/**
 * RadarRepository — Strictly anonymous, aggregate modus trends & telemetry for /api/v1/radar.
 * Zero PII, zero raw phone/account numbers, zero reporter identifiers.
 */
const sqliteDb = require('./sqliteDb');

class RadarRepository {
  async getAnonymousSummary(now = new Date()) {
    const db = await sqliteDb.ensureReady();
    const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
    const sevenDaysAgoIso = new Date(nowMs - 7 * 24 * 60 * 60 * 1000).toISOString();
    const thirtyDaysAgoIso = new Date(nowMs - 30 * 24 * 60 * 60 * 1000).toISOString();

    const [
      entitiesRow,
      reportStatusRows,
      lookups7dRow,
      scans7dRow,
      approvedCategoryRows,
      allActiveCategoryRows,
      signalRows,
      provinceRows,
    ] = await Promise.all([
      db('entities').count('* as cnt').first(),
      db('fraud_reports')
        .select(db.raw("UPPER(COALESCE(status, 'PENDING')) as status_norm"))
        .count('* as cnt')
        .groupBy('status_norm'),
      db('lookup_logs').where('created_at', '>=', sevenDaysAgoIso).count('* as cnt').first(),
      db('fraud_signals').where('created_at', '>=', sevenDaysAgoIso).count('* as cnt').first(),
      db('fraud_reports')
        .select('category')
        .count('* as cnt')
        .whereRaw("UPPER(COALESCE(status, 'PENDING')) = 'APPROVED'")
        .groupBy('category')
        .orderBy('cnt', 'desc')
        .limit(8),
      db('fraud_reports')
        .select('category')
        .count('* as cnt')
        .whereRaw("UPPER(COALESCE(status, 'PENDING')) IN ('APPROVED', 'PENDING')")
        .groupBy('category')
        .orderBy('cnt', 'desc')
        .limit(8),
      db('fraud_signals')
        .select('signal_type')
        .count('* as cnt')
        .where('created_at', '>=', thirtyDaysAgoIso)
        .whereNot('signal_type', 'CLEAN_TEXT')
        .groupBy('signal_type')
        .orderBy('cnt', 'desc')
        .limit(6),
      db('fraud_reports')
        .select('province')
        .count('* as cnt')
        .whereNotNull('province')
        .andWhereNot('province', '')
        .whereRaw("UPPER(COALESCE(status, 'PENDING')) = 'APPROVED'")
        .groupBy('province')
        .orderBy('cnt', 'desc')
        .limit(6),
    ]);

    let approvedReportsTotal = 0;
    let pendingReportsTotal = 0;
    for (const row of reportStatusRows) {
      const count = Number(row.cnt || 0);
      if (row.status_norm === 'APPROVED') approvedReportsTotal += count;
      else if (row.status_norm === 'PENDING') pendingReportsTotal += count;
    }

    const useApproved = approvedCategoryRows.length > 0;
    const categoryRows = useApproved ? approvedCategoryRows : allActiveCategoryRows;

    return {
      stats: {
        totalEntitiesTracked: Number(entitiesRow?.cnt || 0),
        approvedReportsTotal,
        pendingReportsTotal,
        lookupsLast7d: Number(lookups7dRow?.cnt || 0),
        scansLast7d: Number(scans7dRow?.cnt || 0),
      },
      categoriesVerifiedOnly: useApproved,
      topCategories: categoryRows.map((row) => ({
        category: String(row.category || 'other'),
        count: Number(row.cnt || 0),
      })),
      topSignals: signalRows.map((row) => ({
        signalType: String(row.signal_type || 'UNKNOWN'),
        count: Number(row.cnt || 0),
      })),
      topProvinces: provinceRows.map((row) => ({
        province: String(row.province),
        count: Number(row.cnt || 0),
      })),
    };
  }
}

module.exports = new RadarRepository();
