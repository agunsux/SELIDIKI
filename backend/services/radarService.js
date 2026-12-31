// services/radarService.js
/**
 * RadarService — Public anonymous modus trends & aggregate statistics for /api/v1/radar.
 * Zero PII, zero raw phone/account numbers, zero unmasked identifiers.
 */
const { radarRepo } = require('../repositories');

class RadarService {
  static async getRadarSummary(now = new Date()) {
    const summary = await radarRepo.getAnonymousSummary(now);
    return {
      betaMode: true,
      monetizationEnabled: process.env.MONETIZATION_ENABLED === 'true',
      generatedAt: new Date(now).toISOString(),
      stats: summary.stats,
      categoriesVerifiedOnly: summary.categoriesVerifiedOnly,
      topCategories: summary.topCategories,
      topSignals: summary.topSignals,
      topProvinces: summary.topProvinces,
      weeklyTrends: summary.weeklyTrends,
      privacyNotice:
        'Seluruh angka pada Radar Modus merupakan statistik agregat anonim tanpa nomor telepon, rekening, atau data pribadi pengguna.',
    };
  }
}

module.exports = RadarService;
