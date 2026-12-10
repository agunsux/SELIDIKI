'use strict';

const statsService = require('./publicStatsService');
const directory = require('./verifiedEntityService');

module.exports = {
  async read() {
    const [stats, banks] = await Promise.all([statsService.getPublicStats(), directory.list({ category: 'bank_id' })]);
    return {
      api_version: 'v1', release: '1.9.1', dataset_version: stats.whitelist_metadata.version,
      banks: banks.items,
      indicators_updated_at: stats.last_updated_at,
      counts: {
        indonesia_local: stats.by_scope.indonesia_local.total,
        global_threat_intel: stats.by_scope.global_threat_intel.total,
        regulatory_whitelist: stats.verified_whitelist,
      },
      whitelist_snapshots: stats.whitelist_metadata.snapshots,
      modus_categories: stats.top_categories.map(({ category, label }) => ({ category, label })),
      client_rules: {
        statuses: ['verified_legal', 'confirmed_illegal', 'high_risk', 'unreported'],
        unreported_copy: 'Belum ada laporan tercatat — tetap waspada',
        verify_official_domains: true, cache_ttl_seconds: 300, max_directory_page_size: 250,
      },
    };
  },
};