// trust/CommunityConfidenceService.js
/**
 * CommunityConfidenceService — Transparent + Anti-Brigading Confidence Scoring
 *
 * Computes confidence from unique approved reporters (N), geographic spread (province),
 * and temporal spread rather than raw report count alone.
 *
 * Base formula: base = min(1.0, 0.3 + N * 0.05) (if N === 0 -> score: 0.0, level: 'NONE')
 * Modifiers (clamped to [0.0, 1.0]):
 *   - Coordinated burst penalty: N >= 3, all within < 1 hour AND from 1 province -> -50% (botPenaltyApplied: true)
 *   - Low geographic diversity penalty: N >= 3 AND < 2 unique provinces -> -30%
 *   - High geographic diversity boost: >= 10 unique provinces -> +10%
 *   - Historical consistency boost: report span >= 30 days -> +10%
 */

const { communityReportRepo } = require('../repositories');

const ONE_HOUR_MS = 60 * 60 * 1000;
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

class CommunityConfidenceService {
  /**
   * Pure deterministic confidence computation from an array of approved report records.
   * Each report: { reporter_id / reporterId, province, created_at / createdAt }
   */
  static computeFromReports(approvedReports = []) {
    const reports = Array.isArray(approvedReports) ? approvedReports : [];
    const approvedCount = reports.length;

    const reporterSet = new Set();
    const provinceSet = new Set();
    const timestamps = [];

    for (const r of reports) {
      const reporter = r.reporter_id || r.reporterId || null;
      if (reporter) {
        reporterSet.add(String(reporter));
      }
      const prov = r.province ? String(r.province).trim().toUpperCase() : '';
      if (prov) {
        provinceSet.add(prov);
      }
      const rawTs = r.created_at || r.createdAt;
      if (rawTs) {
        const ms = new Date(rawTs).getTime();
        if (Number.isFinite(ms)) timestamps.push(ms);
      }
    }

    const N = reporterSet.size;
    const uniqueProvinces = provinceSet.size;

    if (N === 0) {
      return {
        score: 0.0,
        level: 'NONE',
        baseConfidence: 0.0,
        modifiersApplied: [],
        factors: {
          approvedReports: approvedCount,
          uniqueReporters: 0,
          uniqueProvinces: 0,
          botPenaltyApplied: false,
        },
      };
    }

    const baseConfidence = Number(Math.min(1.0, 0.3 + N * 0.05).toFixed(4));
    let score = baseConfidence;
    const modifiersApplied = [];
    let botPenaltyApplied = false;

    let spanMs = 0;
    if (timestamps.length >= 2) {
      const minTs = Math.min(...timestamps);
      const maxTs = Math.max(...timestamps);
      spanMs = maxTs - minTs;
    }

    const allWithinOneHour = timestamps.length > 0 && spanMs < ONE_HOUR_MS;

    // 1. Coordinated burst penalty (anti-brigading): N >= 3, all within < 1 hour AND from 1 province -> -50%
    if (N >= 3 && allWithinOneHour && uniqueProvinces === 1) {
      score *= 0.5;
      botPenaltyApplied = true;
      modifiersApplied.push({
        code: 'COORDINATED_BURST_PENALTY',
        adjustment: '-50%',
        multiplier: 0.5,
        explanation:
          'Penalti anti-brigading (-50%): >=3 pelapor unik mengirim laporan dalam <1 jam dari 1 provinsi yang sama.',
      });
    } else if (N >= 3 && uniqueProvinces < 2) {
      // 2. Low geographic diversity penalty: N >= 3 AND < 2 unique provinces -> -30%
      score *= 0.7;
      modifiersApplied.push({
        code: 'LOW_GEOGRAPHIC_DIVERSITY_PENALTY',
        adjustment: '-30%',
        multiplier: 0.7,
        explanation:
          'Penalti keragaman geografis rendah (-30%): >=3 pelapor unik berasal dari kurang dari 2 provinsi.',
      });
    }

    // 3. High geographic diversity boost: >= 10 unique provinces -> +10%
    if (uniqueProvinces >= 10) {
      score *= 1.1;
      modifiersApplied.push({
        code: 'HIGH_GEOGRAPHIC_DIVERSITY_BOOST',
        adjustment: '+10%',
        multiplier: 1.1,
        explanation:
          'Bonus sebaran geografis tinggi (+10%): laporan terverifikasi tersebar di >=10 provinsi.',
      });
    }

    // 4. Historical consistency boost: report span >= 30 days -> +10%
    if (spanMs >= THIRTY_DAYS_MS) {
      score *= 1.1;
      modifiersApplied.push({
        code: 'HISTORICAL_CONSISTENCY_BOOST',
        adjustment: '+10%',
        multiplier: 1.1,
        explanation:
          'Bonus konsistensi historis (+10%): rentang waktu laporan terverifikasi >=30 hari.',
      });
    }

    // Clamp to [0.0, 1.0] and normalize floating precision
    const clampedScore = Number(Math.max(0.0, Math.min(1.0, score)).toFixed(4));
    const level = CommunityConfidenceService.scoreToLevel(clampedScore);

    return {
      score: clampedScore,
      level,
      baseConfidence,
      modifiersApplied,
      factors: {
        approvedReports: approvedCount,
        uniqueReporters: N,
        uniqueProvinces,
        botPenaltyApplied,
      },
    };
  }

  /**
   * Map confidence score [0.0, 1.0] to NONE | LOW | MEDIUM | HIGH | VERY_HIGH.
   */
  static scoreToLevel(score) {
    if (!score || score <= 0) return 'NONE';
    if (score < 0.4) return 'LOW';
    if (score < 0.65) return 'MEDIUM';
    if (score < 0.85) return 'HIGH';
    return 'VERY_HIGH';
  }

  /**
   * Evaluate community confidence for an entity ID or lookup hash from approved reports.
   */
  static async evaluate(entityIdOrHash) {
    if (!entityIdOrHash) {
      return CommunityConfidenceService.computeFromReports([]);
    }
    const approvedReports = await communityReportRepo.getApprovedReports(entityIdOrHash);
    return CommunityConfidenceService.computeFromReports(approvedReports);
  }

  /**
   * Backward-compatible method name used by legacy intelligence tests/routes.
   */
  static async calculateConfidence(entityIdOrHash) {
    const result = await CommunityConfidenceService.evaluate(entityIdOrHash);
    return {
      ...result,
      confidence: Math.round(result.score * 100),
      explanation: result.modifiersApplied.map((m) => m.explanation),
    };
  }

  /**
   * Geographic province distribution from approved reports.
   */
  static async getGeographicDiversity(entityIdOrHash) {
    const approvedReports = await communityReportRepo.getApprovedReports(entityIdOrHash);
    const counts = new Map();
    for (const r of approvedReports) {
      const prov = r.province ? String(r.province).trim() : null;
      if (prov) {
        counts.set(prov, (counts.get(prov) || 0) + 1);
      }
    }
    return Array.from(counts.entries()).map(([province, count]) => ({ province, count }));
  }
}

module.exports = CommunityConfidenceService;
