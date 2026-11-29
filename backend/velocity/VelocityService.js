// velocity/VelocityService.js
/**
 * VelocityService — Active Fraud Ring Detection
 *
 * Computes report velocity strictly from valid/non-rejected reports over rolling
 * 1-hour and 24-hour windows, and compares current 24h vs previous 24h for trend.
 * Delegates all persistence strictly through repositories/index.js.
 */

const { communityReportRepo } = require('../repositories');
const BurstDetector = require('./BurstDetector');
const TrendAnalyzer = require('./TrendAnalyzer');
const AlertThresholdEngine = require('./AlertThresholdEngine');

class VelocityService {
  constructor(config = {}) {
    this.burstDetector = new BurstDetector(config.burst || {});
    this.thresholdEngine = new AlertThresholdEngine(config.thresholds || {});
  }

  /**
   * Pure deterministic velocity calculation from rolling window counts.
   *
   * Tiers:
   * - 0 reports in 24h -> score: 0, level: 'NORMAL', isAnomalous: false
   * - 1–3 reports in 24h -> score: 5, level: 'ELEVATED', isAnomalous: false
   * - 4–10 reports in 24h -> score: 15, level: 'HIGH', isAnomalous: true
   * - >10 reports in 24h OR >=10 reports in 1h -> score: 25, level: 'CRITICAL', isAnomalous: true
   *
   * Trend (current 24h vs previous 24h):
   * - ACCELERATING | INCREASING | STABLE | DECREASING
   */
  static computeFromCounts({ reportsLast1h = 0, reportsLast24h = 0, reportsPrev24h = 0 } = {}) {
    const r1h = Math.max(0, Number(reportsLast1h) || 0);
    const r24h = Math.max(0, Number(reportsLast24h) || 0);
    const prev24h = Math.max(0, Number(reportsPrev24h) || 0);

    let score = 0;
    let level = 'NORMAL';
    let isAnomalous = false;

    if (r24h > 10 || r1h >= 10) {
      score = 25;
      level = 'CRITICAL';
      isAnomalous = true;
    } else if (r24h >= 4) {
      score = 15;
      level = 'HIGH';
      isAnomalous = true;
    } else if (r24h >= 1) {
      score = 5;
      level = 'ELEVATED';
      isAnomalous = false;
    } else {
      score = 0;
      level = 'NORMAL';
      isAnomalous = false;
    }

    const trend = VelocityService.computeTrend(r24h, prev24h, r1h);

    return {
      reportsLast24h: r24h,
      reportsLast1h: r1h,
      score,
      level,
      trend,
      isAnomalous,
    };
  }

  /**
   * Compare current 24h volume against previous 24h volume.
   * @returns {'ACCELERATING'|'INCREASING'|'STABLE'|'DECREASING'}
   */
  static computeTrend(reportsLast24h, reportsPrev24h, reportsLast1h = 0) {
    if (reportsLast24h === 0 && reportsPrev24h === 0) {
      return 'STABLE';
    }
    if (reportsLast24h === 0 && reportsPrev24h > 0) {
      return 'DECREASING';
    }
    if (reportsPrev24h === 0 && reportsLast24h > 0) {
      return reportsLast24h >= 4 || reportsLast1h >= 3 ? 'ACCELERATING' : 'INCREASING';
    }

    const changeRatio = (reportsLast24h - reportsPrev24h) / reportsPrev24h;
    if (changeRatio >= 0.5) return 'ACCELERATING';
    if (changeRatio > 0.1) return 'INCREASING';
    if (changeRatio < -0.1) return 'DECREASING';
    return 'STABLE';
  }

  /**
   * Evaluate velocity for an entity ID or lookup hash using valid/non-rejected reports.
   */
  static async evaluate(entityIdOrHash, { now = new Date() } = {}) {
    if (!entityIdOrHash) {
      return VelocityService.computeFromCounts({
        reportsLast1h: 0,
        reportsLast24h: 0,
        reportsPrev24h: 0,
      });
    }

    const counts = await communityReportRepo.getVelocityCounts(entityIdOrHash, now);
    return VelocityService.computeFromCounts(counts);
  }

  /**
   * Instance method preserving backward compatibility with intelligence routes.
   */
  async calculateVelocity(entityIdOrHash, options = {}) {
    const v = await VelocityService.evaluate(entityIdOrHash, options);
    const burstResult = this.burstDetector.detect(v.reportsLast1h);
    const alertsResult = this.thresholdEngine.evaluate({
      reportsPerHour: v.reportsLast1h,
      reportsPerDay: v.reportsLast24h,
      reportsPerWeek: v.reportsLast24h,
      uniqueReporters: 0,
      uniqueDevices: 0,
      burstScore: burstResult.burst_score,
      velocityScore: v.score,
    });

    const severity = v.level.toLowerCase();
    const isActiveAttack = v.isAnomalous && (v.trend === 'ACCELERATING' || v.level === 'CRITICAL');
    const recommendation = VelocityService._generateRecommendation(
      v.score,
      severity,
      isActiveAttack,
      alertsResult
    );

    return {
      ...v,
      velocity_score: v.score,
      severity,
      is_active_attack: isActiveAttack,
      recommendation,
      metrics: {
        reports_per_hour: v.reportsLast1h,
        reports_per_day: v.reportsLast24h,
      },
      burst: burstResult,
      alerts: alertsResult,
    };
  }

  configure(config = {}) {
    if (config.burst) this.burstDetector.configure(config.burst);
    if (config.thresholds) this.thresholdEngine.updateThresholds(config.thresholds);
  }

  static _generateRecommendation(score, severity, isActiveAttack, alerts) {
    if (isActiveAttack) {
      return 'Terdeteksi lonjakan laporan aktif pada entitas ini. Disarankan menunda transaksi dan melakukan verifikasi resmi.';
    }
    if (severity === 'critical' || score >= 25) {
      return 'Aktivitas pelaporan sangat tinggi. Prioritaskan peninjauan moderasi dan hindari transaksi tanpa verifikasi.';
    }
    if (severity === 'high' || score >= 15) {
      return 'Aktivitas pelaporan meningkat signifikan. Pantau perkembangan dan lakukan verifikasi tambahan.';
    }
    if (alerts && alerts.total_alerts > 0) {
      return 'Beberapa ambang batas aktivitas terlewati. Lakukan evaluasi lebih lanjut.';
    }
    return 'Aktivitas pelaporan berada dalam batas normal.';
  }
}

module.exports = VelocityService;
