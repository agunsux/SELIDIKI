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
      weeklyReportCatRows,
      weeklyEntityTypeRows,
      weeklySignalRows,
      weeklyReportDayRows,
      weeklyLookupDayRows,
      weeklyScanDayRows,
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
      db('fraud_reports')
        .select('category')
        .count('* as cnt')
        .where('created_at', '>=', sevenDaysAgoIso)
        .whereRaw("UPPER(COALESCE(status, 'PENDING')) IN ('APPROVED', 'PENDING')")
        .groupBy('category')
        .orderBy('cnt', 'desc')
        .limit(6),
      db('lookup_logs')
        .select('entity_type')
        .count('* as cnt')
        .where('created_at', '>=', sevenDaysAgoIso)
        .groupBy('entity_type')
        .orderBy('cnt', 'desc')
        .limit(6),
      db('fraud_signals')
        .select('signal_type')
        .count('* as cnt')
        .where('created_at', '>=', sevenDaysAgoIso)
        .whereNot('signal_type', 'CLEAN_TEXT')
        .groupBy('signal_type')
        .orderBy('cnt', 'desc')
        .limit(6),
      db('fraud_reports')
        .select(db.raw('SUBSTR(created_at, 1, 10) as day'))
        .count('* as cnt')
        .where('created_at', '>=', sevenDaysAgoIso)
        .whereRaw("UPPER(COALESCE(status, 'PENDING')) IN ('APPROVED', 'PENDING')")
        .groupBy('day'),
      db('lookup_logs')
        .select(db.raw('SUBSTR(created_at, 1, 10) as day'))
        .count('* as cnt')
        .where('created_at', '>=', sevenDaysAgoIso)
        .groupBy('day'),
      db('fraud_signals')
        .select(db.raw('SUBSTR(created_at, 1, 10) as day'))
        .count('* as cnt')
        .where('created_at', '>=', sevenDaysAgoIso)
        .groupBy('day'),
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

    const reportsByDay = new Map(weeklyReportDayRows.map((r) => [String(r.day), Number(r.cnt || 0)]));
    const lookupsByDay = new Map(weeklyLookupDayRows.map((r) => [String(r.day), Number(r.cnt || 0)]));
    const scansByDay = new Map(weeklyScanDayRows.map((r) => [String(r.day), Number(r.cnt || 0)]));
    const dailySeries = [];
    for (let i = 6; i >= 0; i -= 1) {
      const dayKey = new Date(nowMs - i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      dailySeries.push({
        date: dayKey,
        reports: reportsByDay.get(dayKey) || 0,
        lookups: lookupsByDay.get(dayKey) || 0,
        scans: scansByDay.get(dayKey) || 0,
      });
    }

    const totalReports7d = weeklyReportCatRows.reduce((sum, r) => sum + Number(r.cnt || 0), 0);
    const totalLookups7d = Number(lookups7dRow?.cnt || 0);
    const totalScans7d = Number(scans7dRow?.cnt || 0);

    return {
      stats: {
        totalEntitiesTracked: Number(entitiesRow?.cnt || 0),
        approvedReportsTotal,
        pendingReportsTotal,
        lookupsLast7d: totalLookups7d,
        scansLast7d: totalScans7d,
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
      weeklyTrends: {
        windowDays: 7,
        since: sevenDaysAgoIso,
        totalReports: totalReports7d,
        totalLookups: totalLookups7d,
        totalScans: totalScans7d,
        totalActivity: totalReports7d + totalLookups7d + totalScans7d,
        hasLowVolume: totalReports7d + totalLookups7d + totalScans7d < 5,
        byCategory: weeklyReportCatRows.map((row) => ({
          category: String(row.category || 'other'),
          count: Number(row.cnt || 0),
        })),
        byEntityType: weeklyEntityTypeRows.map((row) => ({
          entityType: String(row.entity_type || 'UNKNOWN'),
          count: Number(row.cnt || 0),
        })),
        bySignal: weeklySignalRows.map((row) => ({
          signalType: String(row.signal_type || 'UNKNOWN'),
          count: Number(row.cnt || 0),
        })),
        dailySeries,
      },
    };
  }
}

module.exports = new RadarRepository();
