// test/gate3_velocity_confidence_collector.test.js
/**
 * Gate 3 & 4 Verification Tests:
 *  - VelocityService: all 4 tiers (NORMAL, ELEVATED, HIGH, CRITICAL), based on 24h volume,
 *    ACCELERATING / INCREASING / STABLE / DECREASING trends, exclusion of REJECTED reports
 *  - CommunityConfidenceService: base formula min(1.0, 0.3 + N * 0.05), N=0 -> NONE,
 *    -50% coordinated bot-burst penalty, -30% low geo diversity penalty,
 *    +10% >=10 provinces boost, +10% >=30 days consistency boost, [0.0, 1.0] clamping
 *  - FraudDataCollector: append-only lookup_logs & fraud_signals + strict non-blocking fault isolation
 */

const knexFactory = require('../db/knex');
const repositories = require('../repositories');
const VelocityService = require('../velocity/VelocityService');
const CommunityConfidenceService = require('../trust/CommunityConfidenceService');
const FraudDataCollector = require('../data/FraudDataCollector');
const ReportService = require('../services/reportService');

describe('Gate 3 & 4 — Velocity, Anti-Bot Confidence & FraudDataCollector', () => {
  afterAll(async () => {
    await knexFactory.destroy().catch(() => {});
  });
  describe('3.1 VelocityService — 4 Tiers, Trends & Valid-Report Filtering', () => {
    test('proves all 4 velocity tiers accurately', () => {
      const normal = VelocityService.computeFromCounts({
        reportsLast1h: 0,
        reportsLast24h: 0,
        reportsPrev24h: 0,
      });
      expect(normal).toMatchObject({
        score: 0,
        level: 'NORMAL',
        isAnomalous: false,
        trend: 'STABLE',
      });

      const elevated = VelocityService.computeFromCounts({
        reportsLast1h: 1,
        reportsLast24h: 3,
        reportsPrev24h: 3,
      });
      expect(elevated).toMatchObject({
        score: 5,
        level: 'ELEVATED',
        isAnomalous: false,
        trend: 'STABLE',
      });

      const high = VelocityService.computeFromCounts({
        reportsLast1h: 2,
        reportsLast24h: 6,
        reportsPrev24h: 2,
      });
      expect(high).toMatchObject({
        score: 15,
        level: 'HIGH',
        isAnomalous: true,
        trend: 'ACCELERATING',
      });

      const criticalBy24h = VelocityService.computeFromCounts({
        reportsLast1h: 3,
        reportsLast24h: 11,
        reportsPrev24h: 5,
      });
      expect(criticalBy24h).toMatchObject({
        score: 25,
        level: 'CRITICAL',
        isAnomalous: true,
        trend: 'ACCELERATING',
      });

      // Exactly 10 reports in 24h stays HIGH, even when they all occurred in the last hour.
      const highAtBoundary = VelocityService.computeFromCounts({
        reportsLast1h: 10,
        reportsLast24h: 10,
        reportsPrev24h: 2,
      });
      expect(highAtBoundary).toMatchObject({
        score: 15,
        level: 'HIGH',
        isAnomalous: true,
        trend: 'ACCELERATING',
      });
    });

    test('proves all 4 trend directions (ACCELERATING, INCREASING, STABLE, DECREASING)', () => {
      expect(VelocityService.computeTrend(8, 4)).toBe('ACCELERATING'); // +100%
      expect(VelocityService.computeTrend(12, 10)).toBe('INCREASING'); // +20%
      expect(VelocityService.computeTrend(10, 10)).toBe('STABLE');     // 0%
      expect(VelocityService.computeTrend(3, 10)).toBe('DECREASING');  // -70%
      expect(VelocityService.computeTrend(5, 0)).toBe('ACCELERATING'); // sudden spike from 0
      expect(VelocityService.computeTrend(2, 0)).toBe('INCREASING');
    });

    test('queries DB strictly excluding REJECTED reports across rolling 1h/24h/prev-24h windows', async () => {
      process.env.ENTITY_HMAC_SECRET = 'test-hmac-secret-gate3';
      const testDb = knexFactory.createKnexInstance(':memory:');
      repositories.setDatabase(testDb);
      await repositories.ensureSchema();

      try {
        const now = new Date('2026-11-29T12:00:00.000Z');
        const targetPhone = '081511122233';

        // 2 reports in previous 24h window (30h ago)
        for (let i = 0; i < 2; i++) {
          await ReportService.submitReport({
            entityType: 'PHONE',
            value: targetPhone,
            category: 'phishing',
            reporterId: `prev-${i}`,
            createdAt: new Date(now.getTime() - 30 * 60 * 60 * 1000).toISOString(),
          });
        }

        // 5 valid reports in last 24h (2 within last 1h, 3 within last 6h)
        let entityId;
        for (let i = 0; i < 2; i++) {
          const r = await ReportService.submitReport({
            entityType: 'PHONE',
            value: targetPhone,
            category: 'phishing',
            reporterId: `last1h-${i}`,
            createdAt: new Date(now.getTime() - 20 * 60 * 1000).toISOString(),
          });
          entityId = r.entityId;
        }
        for (let i = 0; i < 3; i++) {
          await ReportService.submitReport({
            entityType: 'PHONE',
            value: targetPhone,
            category: 'phishing',
            reporterId: `last6h-${i}`,
            createdAt: new Date(now.getTime() - 6 * 60 * 60 * 1000).toISOString(),
          });
        }

        // 3 REJECTED reports in last 1h -> MUST be excluded from velocity!
        for (let i = 0; i < 3; i++) {
          const rej = await ReportService.submitReport({
            entityType: 'PHONE',
            value: targetPhone,
            category: 'phishing',
            reporterId: `rejected-${i}`,
            createdAt: new Date(now.getTime() - 10 * 60 * 1000).toISOString(),
          });
          await ReportService.moderateReport(rej.reportId, {
            status: 'REJECTED',
            moderatorId: 'admin',
            note: 'Spam',
          });
        }

        const velocity = await VelocityService.evaluate(entityId, { now });
        expect(velocity.reportsLast1h).toBe(2);
        expect(velocity.reportsLast24h).toBe(5);
        expect(velocity.score).toBe(15);
        expect(velocity.level).toBe('HIGH');
        expect(velocity.trend).toBe('ACCELERATING'); // 5 vs 2 = +150%
        expect(velocity.isAnomalous).toBe(true);
      } finally {
        repositories.setDatabase(null);
        await testDb.destroy();
      }
    });
  });

  describe('3.2 CommunityConfidenceService — Base Math, Bot-Burst Penalty & Boosts', () => {
    const baseTime = new Date('2026-11-29T12:00:00.000Z').getTime();

    test('returns score 0.0 and level NONE when N === 0', () => {
      const res = CommunityConfidenceService.computeFromReports([]);
      expect(res.score).toBe(0.0);
      expect(res.level).toBe('NONE');
      expect(res.baseConfidence).toBe(0.0);
      expect(res.factors).toEqual({
        approvedReports: 0,
        uniqueReporters: 0,
        uniqueProvinces: 0,
        botPenaltyApplied: false,
      });
    });

    test('computes base confidence min(1.0, 0.3 + N * 0.05) cleanly without modifiers', () => {
      // N = 7 unique reporters across 4 provinces over 10 days -> base = 0.65, no penalties/boosts
      const provinces = ['DKI Jakarta', 'Jawa Barat', 'Jawa Timur', 'Bali'];
      const reports = Array.from({ length: 7 }, (_, i) => ({
        reporter_id: `rep-${i}`,
        province: provinces[i % provinces.length],
        created_at: new Date(baseTime - i * 24 * 60 * 60 * 1000).toISOString(),
      }));

      const res = CommunityConfidenceService.computeFromReports(reports);
      expect(res.baseConfidence).toBe(0.65);
      expect(res.score).toBe(0.65);
      expect(res.level).toBe('HIGH');
      expect(res.modifiersApplied).toHaveLength(0);
      expect(res.factors).toEqual({
        approvedReports: 7,
        uniqueReporters: 7,
        uniqueProvinces: 4,
        botPenaltyApplied: false,
      });
    });

    test('applies -50% coordinated bot-burst penalty when N >= 3 within < 1h from 1 province', () => {
      // N = 4 -> base = 0.50; all within 15 minutes from DKI Jakarta -> 0.50 * 0.5 = 0.25
      const reports = Array.from({ length: 4 }, (_, i) => ({
        reporter_id: `bot-${i}`,
        province: 'DKI Jakarta',
        created_at: new Date(baseTime - i * 5 * 60 * 1000).toISOString(),
      }));

      const res = CommunityConfidenceService.computeFromReports(reports);
      expect(res.baseConfidence).toBe(0.5);
      expect(res.score).toBe(0.25);
      expect(res.level).toBe('LOW');
      expect(res.factors.botPenaltyApplied).toBe(true);
      expect(res.modifiersApplied.some((m) => m.code === 'COORDINATED_BURST_PENALTY')).toBe(true);
      expect(res.modifiersApplied[0].explanation).toMatch(/-50%/);
    });

    test('applies -30% low geographic diversity penalty when N >= 3 from 1 province spread over > 1h', () => {
      // N = 4 -> base = 0.50; 1 province spread across 5 days -> 0.50 * 0.7 = 0.35
      const reports = Array.from({ length: 4 }, (_, i) => ({
        reporter_id: `local-${i}`,
        province: 'Jawa Barat',
        created_at: new Date(baseTime - i * 24 * 60 * 60 * 1000).toISOString(),
      }));

      const res = CommunityConfidenceService.computeFromReports(reports);
      expect(res.baseConfidence).toBe(0.5);
      expect(res.score).toBe(0.35);
      expect(res.factors.botPenaltyApplied).toBe(false);
      expect(res.modifiersApplied.some((m) => m.code === 'LOW_GEOGRAPHIC_DIVERSITY_PENALTY')).toBe(true);
    });

    test('applies +10% multi-province boost (>=10 provinces) and +10% historical consistency boost (>=30 days)', () => {
      const provinces = [
        'Aceh', 'Sumut', 'DKI Jakarta', 'Jawa Barat', 'Jawa Tengah',
        'Jawa Timur', 'Bali', 'Sulsel', 'Kaltim', 'Papua',
      ];
      // N = 10 -> base = 0.80; 10 provinces (+10%) + 35 days span (+10%) -> 0.80 * 1.1 * 1.1 = 0.968
      const reports = provinces.map((prov, i) => ({
        reporter_id: `national-${i}`,
        province: prov,
        created_at: new Date(baseTime - i * 4 * 24 * 60 * 60 * 1000).toISOString(), // 36-day span
      }));

      const res = CommunityConfidenceService.computeFromReports(reports);
      expect(res.baseConfidence).toBe(0.8);
      expect(res.score).toBe(0.968);
      expect(res.level).toBe('VERY_HIGH');
      expect(res.factors.uniqueProvinces).toBe(10);
      expect(res.modifiersApplied.some((m) => m.code === 'HIGH_GEOGRAPHIC_DIVERSITY_BOOST')).toBe(true);
      expect(res.modifiersApplied.some((m) => m.code === 'HISTORICAL_CONSISTENCY_BOOST')).toBe(true);
    });
  });

  describe('3.3 FraudDataCollector — Append-Only & Non-Blocking Fault Isolation', () => {
    let testDb;

    beforeEach(async () => {
      testDb = knexFactory.createKnexInstance(':memory:');
      repositories.setDatabase(testDb);
      await repositories.ensureSchema();
    });

    afterEach(async () => {
      repositories.setDatabase(null);
      await testDb.destroy();
    });

    test('appends lookup_logs and fraud_signals cleanly', async () => {
      const lookupRes = await FraudDataCollector.logLookup({
        queryId: 'q-lookup-1',
        entityId: 'ent-1',
        entityType: 'PHONE',
        lookupHash: 'hash-abc',
        riskScore: 45,
        riskLabel: 'INDIKASI_RISIKO',
        cacheHit: false,
      });
      expect(lookupRes.logged).toBe(true);

      const logs = await FraudDataCollector.getLookupLogs('hash-abc');
      expect(logs).toHaveLength(1);
      expect(logs[0].query_id).toBe('q-lookup-1');
      expect(logs[0].risk_score).toBe(45);

      const sigRes = await FraudDataCollector.logFraudSignal({
        queryId: 'q-sig-1',
        signalType: 'OTP_PIN_REQUEST',
        source: 'chat',
        riskScore: 70,
        extractedEntities: [{ type: 'PHONE', lookupHash: 'hash-abc' }],
        signals: [{ code: 'OTP_PIN_REQUEST', weight: 35 }],
        textHash: 'text-hash-1',
      });
      expect(sigRes.logged).toBe(true);

      const signals = await FraudDataCollector.getFraudSignals({ signalType: 'OTP_PIN_REQUEST' });
      expect(signals).toHaveLength(1);
      expect(signals[0].query_id).toBe('q-sig-1');
    });

    test('never throws or fails caller when underlying storage fails', async () => {
      const failingRepo = {
        insertLookupLog: async () => {
          throw new Error('DISK_FULL_SIMULATED');
        },
        insertFraudSignal: async () => {
          throw new Error('DB_TIMEOUT_SIMULATED');
        },
      };

      const res1 = await FraudDataCollector.logLookup(
        { queryId: 'q-fail', entityType: 'PHONE', lookupHash: 'h1' },
        failingRepo
      );
      expect(res1.logged).toBe(false);
      expect(res1.error).toContain('DISK_FULL_SIMULATED');

      const res2 = await FraudDataCollector.logFraudSignal(
        { queryId: 'q-fail-2', signalType: 'PHISHING_LINK' },
        failingRepo
      );
      expect(res2.logged).toBe(false);
      expect(res2.error).toContain('DB_TIMEOUT_SIMULATED');

      // Fire-and-forget returns synchronously without throwing
      expect(() =>
        FraudDataCollector.recordLookupAsync(
          { queryId: 'q-async', entityType: 'PHONE', lookupHash: 'h2' },
          failingRepo
        )
      ).not.toThrow();
    });
  });
});
