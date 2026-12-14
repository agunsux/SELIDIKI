// services/opsMetricsService.js
/**
 * OpsMetricsService — Aggregates 90-day validation KPIs & recent moderation audit trail
 * strictly via repository interfaces (zero direct DB access).
 */
const {
  intelligenceCollectorRepo,
  communityReportRepo,
  disputeRepo,
  merchantRepo,
  apiKeyRepo,
  moderationAuditRepo,
  botRepo,
} = require('../repositories');
const ApiKeyService = require('./apiKeyService');
const MonthlyMaintenanceService = require('./monthlyMaintenanceService');

class OpsMetricsService {
  static async getOpsMetrics(now = new Date()) {
    const sevenDaysAgoIso = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const billingPeriod = ApiKeyService.getCurrentBillingPeriod(now);

    const [
      lookupCounts,
      reportCounts,
      disputeCounts,
      merchantsActive,
      apiKeyMetrics,
      recentAuditLogs,
      botStats,
      monthlyAutomation,
    ] = await Promise.all([
      intelligenceCollectorRepo.getLookupCounts(sevenDaysAgoIso),
      communityReportRepo.getStatusCounts(),
      disputeRepo.getStatusCounts(),
      merchantRepo.countActive(),
      apiKeyRepo.getMetrics(billingPeriod),
      moderationAuditRepo.list(25),
      botRepo.getMonthlyBotStats(billingPeriod),
      MonthlyMaintenanceService.getAutomationStatus(now),
    ]);

    return {
      generatedAt: now.toISOString(),
      billingPeriod,
      lookupsTotal: lookupCounts.total,
      lookupsLast7d: lookupCounts.sinceCount,
      reportsTotal: reportCounts.total,
      reportsPending: reportCounts.pending,
      reportsApproved: reportCounts.approved,
      reportsRejected: reportCounts.rejected,
      disputesOpen: disputeCounts.open,
      disputesResolvedCleared: disputeCounts.resolvedCleared,
      merchantsActive,
      b2bKeysActive: apiKeyMetrics.b2bKeysActive,
      b2bLookupsThisMonth: apiKeyMetrics.b2bLookupsThisMonth,
      botStats,
      monthlyAutomation,
      recentAuditLogs,
    };
  }
}

module.exports = OpsMetricsService;
