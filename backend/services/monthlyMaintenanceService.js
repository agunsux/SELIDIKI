'use strict';

/**
 * MonthlyMaintenanceService — Scheduled 5th-of-Month Maintenance Pipeline.
 *
 * Orchestrates:
 *  1. Legal threat-intel & regulatory feed synchronization
 *  2. Telco prepaid phone recency decay (> 180 days without fresh reports)
 *  3. Stale unpromoted social_signal_staging cleanup (> 120 days)
 *  4. Persistent audit logging in `monthly_maintenance_runs`
 *
 * Strictly enforces DI: routes -> services -> repositories -> sqliteDb.
 */
const { socialSignalRepo } = require('../repositories');
const ThreatFeedSyncService = require('./threatFeedSyncService');
const PublicStatsService = require('./publicStatsService');

const PHONE_RECENCY_DECAY_DAYS = 180;
const STAGING_PRUNE_DAYS = 120;
const SCHEDULE_DAY_OF_MONTH = 5;
const SCHEDULE_HOUR_UTC = 2; // 09:00 WIB

function computeNextMonthlySchedule(now = new Date()) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const candidateThisMonth = new Date(Date.UTC(year, month, SCHEDULE_DAY_OF_MONTH, SCHEDULE_HOUR_UTC, 0, 0));
  if (candidateThisMonth.getTime() > now.getTime()) {
    return candidateThisMonth.toISOString();
  }
  return new Date(Date.UTC(year, month + 1, SCHEDULE_DAY_OF_MONTH, SCHEDULE_HOUR_UTC, 0, 0)).toISOString();
}

class MonthlyMaintenanceService {
  static nextScheduledRunIso(now = new Date()) {
    return computeNextMonthlySchedule(now);
  }

  static async runMonthlyMaintenance({
    dryRun = false,
    syncFeeds = true,
    provider = 'none',
    tweetsScanned = 0,
    signalsStaged = 0,
    entitiesPromoted = 0,
    notes = null,
    sources = undefined,
    fetchImpl = global.fetch,
    now = new Date(),
  } = {}) {
    const nowIso = now instanceof Date ? now.toISOString() : new Date(now).toISOString();

    if (dryRun) {
      const summary = await socialSignalRepo.getAutomationSummary();
      return {
        dryRun: true,
        runAt: nowIso,
        provider,
        tweetsScanned: Number(tweetsScanned) || 0,
        signalsStaged: Number(signalsStaged) || 0,
        entitiesPromoted: Number(entitiesPromoted) || 0,
        phonesDecayed: 0,
        stagingPruned: 0,
        feedsSynced: 0,
        status: 'DRY_RUN',
        nextScheduledAt: computeNextMonthlySchedule(new Date(nowIso)),
        currentCounts: {
          stagingCandidates: summary.stagingCandidates,
          promotedActive: summary.promotedActive,
          phonesDecayedTotal: summary.phonesDecayed,
        },
      };
    }

    let feedsSynced = 0;
    let feedResults = [];
    let feedNotes = '';
    if (syncFeeds) {
      const feedOutcome = await ThreatFeedSyncService.syncAllFeeds({
        ...(Array.isArray(sources) && sources.length ? { sources } : {}),
        fetchImpl,
      });
      feedsSynced = feedOutcome.sourcesSucceeded;
      feedResults = feedOutcome.results.map(({ source, status, recordsIngested, recordsUpdated, durationMs }) =>
        ({ source, status, recordsIngested, recordsUpdated, durationMs }));
      feedNotes = `feeds=${feedOutcome.sourcesSucceeded}/${feedOutcome.sourcesAttempted}`;
    }

    const phonesDecayed = await socialSignalRepo.decayStalePhones({
      staleDays: PHONE_RECENCY_DECAY_DAYS,
      nowIso,
    });

    const stagingPruned = await socialSignalRepo.pruneOldStaging({
      maxAgeDays: STAGING_PRUNE_DAYS,
      minDistinctAuthors: 3,
      nowIso,
    });

    const combinedNotes = [
      notes ? String(notes).trim() : null,
      feedNotes || null,
      `staging_pruned=${stagingPruned}`,
    ]
      .filter(Boolean)
      .join(' | ');

    const runLog = await socialSignalRepo.recordMaintenanceRun({
      runAt: nowIso,
      provider,
      tweetsScanned,
      signalsStaged,
      entitiesPromoted,
      phonesDecayed,
      feedsSynced,
      status: 'SUCCESS',
      notes: combinedNotes,
    });

    PublicStatsService.clearCache();

    return {
      dryRun: false,
      runId: runLog.id,
      runAt: nowIso,
      provider,
      tweetsScanned: Number(tweetsScanned) || 0,
      signalsStaged: Number(signalsStaged) || 0,
      entitiesPromoted: Number(entitiesPromoted) || 0,
      phonesDecayed,
      stagingPruned,
      feedsSynced,
      status: 'SUCCESS',
      notes: combinedNotes,
      nextScheduledAt: computeNextMonthlySchedule(new Date(nowIso)),
      feedResults,
    };
  }

  static async getAutomationStatus(now = new Date()) {
    const summary = await socialSignalRepo.getAutomationSummary();
    const latestProvider = summary.latestRun?.provider || 'none';
    const providerActive = ['twitterapi_io', 'apify'].includes(latestProvider);

    return {
      scheduleLabel: 'Tanggal 5 tiap bulan · 09:00 WIB (02:00 UTC)',
      nextScheduledAt: computeNextMonthlySchedule(now),
      lastRunAt: summary.latestRun?.run_at || null,
      lastRunStatus: summary.latestRun?.status || 'BELUM_PERNAH_JALAN',
      lastProvider: latestProvider,
      providerStatus: providerActive ? 'ACTIVE' : 'WAITING_GITHUB_SECRET',
      stagingRows: summary.stagingRows,
      stagingCandidates: summary.stagingCandidates,
      promotedActive: summary.promotedActive,
      phonesDecayed: summary.phonesDecayed,
      recentRuns: summary.recentRuns,
    };
  }
}

MonthlyMaintenanceService.PHONE_RECENCY_DECAY_DAYS = PHONE_RECENCY_DECAY_DAYS;
MonthlyMaintenanceService.STAGING_PRUNE_DAYS = STAGING_PRUNE_DAYS;

module.exports = MonthlyMaintenanceService;
