// test/gate5_concurrency_load.test.js
/**
 * Gate 5 — SQLite Concurrency Hardening, 100-Request Load Test & Legacy Bypass Closure
 *
 * Uses a real temporary file-backed SQLite database to genuinely exercise:
 *  - PRAGMA journal_mode = WAL, PRAGMA foreign_keys = ON, PRAGMA busy_timeout = 5000
 *  - 100 concurrent POST /api/v1/entity/check requests (phone & bank/e-wallet mix)
 *  - Concurrent duplicate report brigading (atomic 201 vs 409 dedup)
 *  - Concurrent distinct reports + concurrent admin approvals on the same entity (0 lost updates)
 *  - Legacy POST /api/v1/report PENDING isolation & 410 deprecated link check
 *  - 0 unhandled rejections, 0 SQLITE_BUSY/lock errors, p50/p95 latency reporting
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { performance } = require('perf_hooks');
const request = require('supertest');
const jwt = require('jsonwebtoken');

const app = require('../server');
const knexFactory = require('../db/knex');
const repositories = require('../repositories');
const { resetMigrationCache } = require('../db/sqliteMigrations');

const JWT_SECRET = process.env.JWT_SECRET || 'selidiki_secret_key_change_in_production';

function percentile(sortedValues, p) {
  if (!sortedValues.length) return 0;
  const idx = Math.min(
    sortedValues.length - 1,
    Math.max(0, Math.ceil((p / 100) * sortedValues.length) - 1)
  );
  return Number(sortedValues[idx].toFixed(2));
}

describe('Gate 5 — SQLite WAL Concurrency, 100x Load Test & Legacy Bypass Closure', () => {
  let tempDir;
  let tempDbPath;
  let fileDb;
  let adminToken;
  const pilotKey = 'selidiki-gate5-load-key';
  const unhandledRejections = [];
  const origEnv = {};

  const onUnhandledRejection = (reason) => {
    unhandledRejections.push(reason);
  };

  beforeAll(async () => {
    process.on('unhandledRejection', onUnhandledRejection);

    for (const k of [
      'ENTITY_HMAC_SECRET',
      'PILOT_API_KEYS',
      'API_RATE_LIMIT_MAX',
      'ENTITY_CHECK_RATE_LIMIT_MAX',
      'REPORTS_RATE_LIMIT_MAX',
    ]) {
      origEnv[k] = process.env[k];
    }

    process.env.ENTITY_HMAC_SECRET = 'test-hmac-secret-gate5-load';
    process.env.PILOT_API_KEYS = pilotKey;
    process.env.API_RATE_LIMIT_MAX = '1000';
    process.env.ENTITY_CHECK_RATE_LIMIT_MAX = '1000';
    process.env.REPORTS_RATE_LIMIT_MAX = '1000';

    adminToken = jwt.sign({ uid: 'gate5-admin', phoneHash: 'ph-g5-admin', role: 'admin' }, JWT_SECRET);

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'selidiki-gate5-'));
    tempDbPath = path.join(tempDir, 'gate5_wal_test.sqlite');
    fileDb = knexFactory.createKnexInstance(tempDbPath);
    repositories.setDatabase(fileDb);
    await repositories.ensureSchema();
  });

  afterAll(async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));

    repositories.setDatabase(null);
    resetMigrationCache(fileDb);
    await fileDb.destroy();
    await knexFactory.destroy().catch(() => {});

    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup errors on Windows if file handle is releasing
    }

    for (const [k, v] of Object.entries(origEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }

    process.off('unhandledRejection', onUnhandledRejection);
    expect(unhandledRejections).toEqual([]);
  });

  test('verifies SQLite WAL mode, foreign_keys=ON, and busy_timeout=5000 on file-backed connection', async () => {
    const [jmRow] = await fileDb.raw('PRAGMA journal_mode;');
    const [fkRow] = await fileDb.raw('PRAGMA foreign_keys;');
    const [btRow] = await fileDb.raw('PRAGMA busy_timeout;');

    expect(String(jmRow.journal_mode).toLowerCase()).toBe('wal');
    expect(Number(fkRow.foreign_keys)).toBe(1);
    expect(Number(btRow.timeout ?? btRow.busy_timeout)).toBe(5000);
  });

  test('handles 100 concurrent POST /api/v1/entity/check requests with 0 errors and reports p50/p95 latency', async () => {
    const banks = ['BCA', 'BRI', 'BNI', 'MANDIRI', 'DANA', 'OVO', 'GOPAY', 'SEABANK', 'JAGO', 'BSI'];

    const payloads = Array.from({ length: 100 }, (_, i) => {
      if (i % 2 === 0) {
        const suffix = String(10000000 + i).slice(-8);
        return { type: 'PHONE', value: `0812${suffix}` };
      }
      const bank = banks[i % banks.length];
      const acct = String(1000000000 + i);
      return { type: 'BANK_ACCOUNT', value: `${bank}:${acct}` };
    });

    const lockErrors = [];
    const latencies = [];

    const results = await Promise.all(
      payloads.map(async (payload) => {
        const start = performance.now();
        const res = await request(app)
          .post('/api/v1/entity/check')
          .set('X-API-Key', pilotKey)
          .send(payload);
        const elapsed = performance.now() - start;
        latencies.push(elapsed);

        const bodyStr = JSON.stringify(res.body || {});
        if (/SQLITE_BUSY|database is locked/i.test(bodyStr)) {
          lockErrors.push(bodyStr);
        }
        return res;
      })
    );

    const status200Count = results.filter((r) => r.status === 200).length;
    const sorted = [...latencies].sort((a, b) => a - b);
    const p50 = percentile(sorted, 50);
    const p95 = percentile(sorted, 95);
    const max = percentile(sorted, 100);

    // Emit raw Gate 5 latency metrics for verification log
    console.log(
      `[GATE 5 LOAD] 100 concurrent entity/check -> ${status200Count}/100 HTTP 200 | p50=${p50}ms | p95=${p95}ms | max=${max}ms | lockErrors=${lockErrors.length}`
    );

    expect(lockErrors).toEqual([]);
    expect(status200Count).toBe(100);
    expect(unhandledRejections).toEqual([]);

    for (const res of results) {
      expect(typeof res.body.queryId).toBe('string');
      expect(res.body.entity.maskedDisplay).toBeDefined();
      expect(['BELUM_ADA_LAPORAN', 'PERLU_DIWASPADAI', 'INDIKASI_RISIKO', 'RISIKO_TINGGI']).toContain(
        res.body.risk.label
      );
      expect(res.body.actions.disputeUrl).toBe('https://selidiki.id/sanggah');
    }
  }, 20000);

  test('enforces atomic deduplication (1x 201, 9x 409) under 10 concurrent duplicate report submissions', async () => {
    const dupUserToken = jwt.sign({ uid: 'gate5-brigade-user', role: 'user' }, JWT_SECRET);

    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        request(app)
          .post('/api/v1/reports')
          .set('Authorization', `Bearer ${dupUserToken}`)
          .send({
            entityType: 'PHONE',
            value: idx % 2 === 0 ? '0818-5555-9999' : '+6281855559999',
            category: 'phishing',
            description: `Concurrent duplicate attempt #${idx}`,
            province: 'DKI Jakarta',
          })
      )
    );

    const created = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409);
    const others = responses.filter((r) => r.status !== 201 && r.status !== 409);

    expect(others).toEqual([]);
    expect(created).toHaveLength(1);
    expect(conflicts).toHaveLength(9);

    // Verify PENDING report did not inflate score
    const entity = await repositories.entityRepo.findById(created[0].body.entityId);
    expect(entity.riskScore).toBe(0);
    expect(entity.approvedReportsCount).toBe(0);
  });

  test('handles concurrent reports and concurrent admin approvals on the SAME entity with 0 lost updates', async () => {
    const targetAccount = 'BCA:5555666677';
    const provinces = [
      'DKI Jakarta', 'Jawa Barat', 'Jawa Tengah', 'Jawa Timur', 'Bali',
      'Sumatera Utara', 'Sulawesi Selatan', 'Kalimantan Timur', 'Banten', 'DI Yogyakarta',
    ];

    // 1. Fire 10 concurrent reports from 10 distinct users on the SAME entity
    const submitResults = await Promise.all(
      Array.from({ length: 10 }, (_, i) => {
        const token = jwt.sign({ uid: `gate5-reporter-${i}`, role: 'user' }, JWT_SECRET);
        return request(app)
          .post('/api/v1/reports')
          .set('Authorization', `Bearer ${token}`)
          .send({
            entityType: 'BANK_ACCOUNT',
            value: targetAccount,
            category: 'dp_scam',
            description: `Concurrent distinct report #${i}`,
            province: provinces[i],
          });
      })
    );

    expect(submitResults.every((r) => r.status === 201)).toBe(true);
    const entityId = submitResults[0].body.entityId;
    const reportIds = submitResults.map((r) => r.body.reportId);

    // All 10 are PENDING -> entity risk_score MUST still be 0
    const beforeApprovals = await repositories.entityRepo.findById(entityId);
    expect(beforeApprovals.riskScore).toBe(0);
    expect(beforeApprovals.approvedReportsCount).toBe(0);

    // 2. Fire 10 concurrent admin approvals (scoreDelta = 7 each -> exact expected final score = 70)
    const approvalLatencies = [];
    const approvalResults = await Promise.all(
      reportIds.map(async (reportId) => {
        const start = performance.now();
        const res = await request(app)
          .patch(`/api/v1/admin/reports/${reportId}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ status: 'APPROVED', note: 'Concurrent approval verification', scoreDelta: 7 });
        approvalLatencies.push(performance.now() - start);
        return res;
      })
    );

    const sortedLat = [...approvalLatencies].sort((a, b) => a - b);
    const p50 = percentile(sortedLat, 50);
    const p95 = percentile(sortedLat, 95);
    console.log(
      `[GATE 5 CONCURRENCY] 10 concurrent approvals (same entity) -> ${approvalResults.filter((r) => r.status === 200).length}/10 HTTP 200 | p50=${p50}ms | p95=${p95}ms`
    );

    expect(approvalResults.every((r) => r.status === 200)).toBe(true);

    // 3. Verify ZERO lost updates: final score = 70, approved count = 10, exact 10 history rows
    const afterApprovals = await repositories.entityRepo.findById(entityId);
    expect(afterApprovals.riskScore).toBe(70);
    expect(afterApprovals.approvedReportsCount).toBe(10);

    const history = await repositories.entityRepo.getScoreHistory(entityId, 50);
    expect(history).toHaveLength(10);

    // Verify contiguous score ledger: every step adds +7 without overlap or lost update
    const sortedByPrev = [...history].sort((a, b) => a.previous_score - b.previous_score);
    for (let i = 0; i < 10; i++) {
      expect(sortedByPrev[i].previous_score).toBe(i * 7);
      expect(sortedByPrev[i].delta).toBe(7);
      expect(sortedByPrev[i].new_score).toBe((i + 1) * 7);
    }

    // Verify lookup reflects accumulated 70 reports + 15 HIGH velocity (10 reports in 24h & 1h -> 25 CRITICAL) -> clamped 95 RISIKO_TINGGI
    const checkRes = await request(app)
      .post('/api/v1/entity/check')
      .set('X-API-Key', pilotKey)
      .send({ type: 'BANK_ACCOUNT', value: targetAccount });

    expect(checkRes.status).toBe(200);
    expect(checkRes.body.risk.breakdown.reports).toBe(70);
    expect(checkRes.body.velocity.reportsLast1h).toBe(10);
    expect(checkRes.body.velocity.level).toBe('CRITICAL');
    expect(checkRes.body.velocity.score).toBe(25);
    expect(checkRes.body.risk.score).toBe(95);
    expect(checkRes.body.risk.label).toBe('RISIKO_TINGGI');
    expect(checkRes.body.confidence.factors.approvedReports).toBe(10);
    expect(checkRes.body.confidence.factors.uniqueProvinces).toBe(10);
  });

  test('closes legacy POST /api/v1/report bypass (enforces PENDING isolation, 409 dedup, and 410 deprecated link)', async () => {
    const legacyUserToken = jwt.sign({ uid: 'gate5-legacy-user', role: 'user' }, JWT_SECRET);

    // 1. Legacy phone submit routes through hardened PENDING workflow
    const r1 = await request(app)
      .post('/api/v1/report')
      .set('Authorization', `Bearer ${legacyUserToken}`)
      .send({
        target_type: 'phone',
        target: '0817-1234-567',
        category: 'marketplace_scam',
        description: 'Legacy endpoint test',
      });

    expect(r1.status).toBe(200);
    expect(r1.body.success).toBe(true);
    expect(r1.body.data.status).toBe('PENDING');

    // Entity score MUST remain 0 (no immediate inflation!)
    const entity = await repositories.entityRepo.findById(r1.body.data.entity_id);
    expect(entity.riskScore).toBe(0);

    // 2. Duplicate via legacy endpoint MUST return 409
    const rDup = await request(app)
      .post('/api/v1/report')
      .set('Authorization', `Bearer ${legacyUserToken}`)
      .send({
        target_type: 'phone',
        target: '+628171234567',
        category: 'marketplace_scam',
      });
    expect(rDup.status).toBe(409);

    // 3. Deprecated legacy 'link' target returns 410 Gone
    const rLink = await request(app)
      .post('/api/v1/report')
      .set('Authorization', `Bearer ${legacyUserToken}`)
      .send({
        target_type: 'link',
        target: 'https://phish.example.xyz',
        category: 'phishing',
      });
    expect(rLink.status).toBe(410);
  });
});
