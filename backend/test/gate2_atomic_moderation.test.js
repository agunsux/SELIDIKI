// test/gate2_atomic_moderation.test.js
/**
 * Gate 2 Verification Tests:
 *  - Cumulative risk accumulation (45 + 10 -> 55, never overwrites to 10/20) + clamping [0, 100]
 *  - Auditable risk_score_history entries
 *  - Atomic rollback on mid-transaction error
 *  - PENDING isolation on new report submission
 *  - Reporter deduplication (HTTP 409 on duplicate active report)
 *  - Admin APPROVED trigger executes atomic accumulation + audit log
 *  - Dispute surfacing (OPEN / UNDER_REVIEW) & RESOLVED_CLEARED negative adjustment in risk_score_history
 */

const knexFactory = require('../db/knex');
const repositories = require('../repositories');
const ReportService = require('../services/reportService');
const DisputeService = require('../services/disputeService');
const EntityNormalizer = require('../utils/entityNormalizer');

describe('Gate 2 — Atomic Risk Accumulation, Moderation & Disputes', () => {
  let testDb;

  beforeEach(async () => {
    process.env.ENTITY_HMAC_SECRET = 'test-hmac-secret-gate2';
    testDb = knexFactory.createKnexInstance(':memory:');
    repositories.setDatabase(testDb);
    await repositories.ensureSchema();
  });

  afterEach(async () => {
    repositories.setDatabase(null);
    await testDb.destroy();
  });

  afterAll(async () => {
    await knexFactory.destroy().catch(() => {});
  });

  test('accumulates score cumulatively (45 -> 55) and writes risk_score_history (never overwrites)', async () => {
    const norm = EntityNormalizer.normalizeBankAccount('BCA:1234567890');
    const entity = await repositories.entityRepo.findOrCreate({
      entityType: norm.type,
      lookupHash: norm.lookupHash,
      bankCode: norm.bankCode,
      maskedDisplay: norm.maskedDisplay,
    });

    // Seed score to 45 via atomic accumulation
    const step1 = await ReportService.accumulateScore(entity.id, 45, {
      reason: 'Initial verified risk accumulation',
      sourceType: 'REPORT_APPROVED',
      sourceRefId: 'seed-1',
    });
    expect(step1.previousScore).toBe(0);
    expect(step1.newScore).toBe(45);

    // Add +10 -> MUST become 55 (never overwrite to 10 or 20)
    const step2 = await ReportService.accumulateScore(entity.id, 10, {
      reason: 'Second approved community report',
      sourceType: 'REPORT_APPROVED',
      sourceRefId: 'seed-2',
    });
    expect(step2.previousScore).toBe(45);
    expect(step2.delta).toBe(10);
    expect(step2.newScore).toBe(55);

    const persisted = await repositories.entityRepo.findById(entity.id);
    expect(persisted.riskScore).toBe(55);

    // Verify clamping at upper bound 100 and lower bound 0
    const clampedHigh = await ReportService.accumulateScore(entity.id, 80, {
      reason: 'High severity escalation',
      sourceType: 'REPORT_APPROVED',
      sourceRefId: 'seed-3',
    });
    expect(clampedHigh.newScore).toBe(100);

    const clampedLow = await ReportService.accumulateScore(entity.id, -150, {
      reason: 'Full clearance adjustment',
      sourceType: 'DISPUTE_CLEARED',
      sourceRefId: 'disp-1',
    });
    expect(clampedLow.newScore).toBe(0);

    // Verify all 4 auditable history rows exist
    const history = await ReportService.getScoreHistory(entity.id);
    expect(history).toHaveLength(4);
    const fiftyFiveEntry = history.find((h) => h.source_ref_id === 'seed-2');
    expect(fiftyFiveEntry).toBeDefined();
    expect(fiftyFiveEntry.previous_score).toBe(45);
    expect(fiftyFiveEntry.delta).toBe(10);
    expect(fiftyFiveEntry.new_score).toBe(55);
  });

  test('rolls back entity score update atomically when history insertion fails mid-transaction', async () => {
    const norm = EntityNormalizer.normalizePhone('081299988877');
    const entity = await repositories.entityRepo.findOrCreate({
      entityType: norm.type,
      lookupHash: norm.lookupHash,
      maskedDisplay: norm.maskedDisplay,
    });

    await ReportService.accumulateScore(entity.id, 45, {
      reason: 'Baseline score 45',
      sourceType: 'REPORT_APPROVED',
      sourceRefId: 'base-1',
    });

    // Inject failure right after entity UPDATE and before risk_score_history INSERT
    await expect(
      ReportService.accumulateScore(entity.id, 10, {
        reason: 'Simulated failure after update',
        sourceType: 'REPORT_APPROVED',
        sourceRefId: 'fail-1',
        onBeforeHistoryInsert: async () => {
          throw new Error('SIMULATED_DB_FAILURE');
        },
      })
    ).rejects.toThrow('SIMULATED_DB_FAILURE');

    // Entity score MUST still be 45 (rolled back, NOT 55)
    const afterRollback = await repositories.entityRepo.findById(entity.id);
    expect(afterRollback.riskScore).toBe(45);

    // History MUST still have only the 1 original baseline row
    const history = await ReportService.getScoreHistory(entity.id);
    expect(history).toHaveLength(1);
    expect(history[0].new_score).toBe(45);
  });

  test('isolates PENDING reports from public risk score and rejects duplicate reporter with HTTP 409', async () => {
    const first = await ReportService.submitReport({
      entityType: 'PHONE',
      value: '081355566677',
      category: 'marketplace_scam',
      description: 'Penjual meminta DP lalu memblokir nomor',
      province: 'DKI Jakarta',
      reporterId: 'user-reporter-1',
    });

    expect(first.status).toBe('PENDING');

    // Verify PENDING report did NOT inflate entity score
    const entityBeforeApproval = await repositories.entityRepo.findById(first.entityId);
    expect(entityBeforeApproval.riskScore).toBe(0);
    expect(entityBeforeApproval.approvedReportsCount).toBe(0);

    // Same reporter submitting duplicate active report MUST throw ConflictError (HTTP 409)
    await expect(
      ReportService.submitReport({
        entityType: 'PHONE',
        value: '+62 813-5556-6677', // different format, same canonical phone!
        category: 'marketplace_scam',
        description: 'Duplicate brigade attempt',
        reporterId: 'user-reporter-1',
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'DUPLICATE_REPORT',
    });

    // A different reporter CAN submit a separate PENDING report
    const second = await ReportService.submitReport({
      entityType: 'PHONE',
      value: '6281355566677',
      category: 'marketplace_scam',
      description: 'Laporan kedua dari pelapor berbeda',
      province: 'Jawa Barat',
      reporterId: 'user-reporter-2',
    });
    expect(second.status).toBe('PENDING');
    expect(second.entityId).toBe(first.entityId);

    // Still 0 before any moderator approval
    const stillZero = await repositories.entityRepo.findById(first.entityId);
    expect(stillZero.riskScore).toBe(0);
  });

  test('APPROVED moderation atomically accumulates score and writes audit log; REJECTED leaves score unchanged', async () => {
    const r1 = await ReportService.submitReport({
      entityType: 'BANK_ACCOUNT',
      value: 'BRI:987654321012',
      category: 'dp_scam',
      description: 'Memaksa DP tanpa rekber',
      province: 'Jawa Timur',
      reporterId: 'rep-A',
    });

    // Seed entity to 45 first to verify cumulative moderation approval (45 + 10 = 55)
    await ReportService.accumulateScore(r1.entityId, 45, {
      reason: 'Prior verified incidents',
      sourceType: 'REPORT_APPROVED',
      sourceRefId: 'prior-1',
    });

    const r2 = await ReportService.submitReport({
      entityType: 'BANK_ACCOUNT',
      value: 'BRI:987654321012',
      category: 'dp_scam',
      description: 'Laporan tidak cukup bukti',
      province: 'Jawa Tengah',
      reporterId: 'rep-B',
    });

    // Reject r2 -> score MUST remain 45
    const rejected = await ReportService.moderateReport(r2.reportId, {
      status: 'REJECTED',
      moderatorId: 'mod-admin-1',
      note: 'Bukti tidak mencukupi',
    });
    expect(rejected.report.status).toBe('REJECTED');
    expect(rejected.scoreUpdate).toBeNull();
    expect((await repositories.entityRepo.findById(r1.entityId)).riskScore).toBe(45);

    // Approve r1 with delta +10 -> score MUST accumulate 45 -> 55 atomically
    const approved = await ReportService.moderateReport(r1.reportId, {
      status: 'APPROVED',
      moderatorId: 'mod-admin-1',
      note: 'Bukti transfer dan chat terverifikasi',
      scoreDelta: 10,
    });
    expect(approved.report.status).toBe('APPROVED');
    expect(approved.scoreUpdate.previousScore).toBe(45);
    expect(approved.scoreUpdate.delta).toBe(10);
    expect(approved.scoreUpdate.newScore).toBe(55);

    const entityAfter = await repositories.entityRepo.findById(r1.entityId);
    expect(entityAfter.riskScore).toBe(55);
    expect(entityAfter.approvedReportsCount).toBe(1);

    // Verify audit log recorded
    const auditLogs = await ReportService.getAuditLogsForReport(r1.reportId);
    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0].action).toBe('REPORT_APPROVED');
    expect(auditLogs[0].actor_id).toBe('mod-admin-1');

    // Re-moderating already approved report MUST fail with 409
    await expect(
      ReportService.moderateReport(r1.reportId, {
        status: 'APPROVED',
        moderatorId: 'mod-admin-1',
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'REPORT_ALREADY_MODERATED' });
  });

  test('disputes surface OPEN/UNDER_REVIEW and RESOLVED_CLEARED records negative adjustment in risk_score_history', async () => {
    const submitted = await ReportService.submitReport({
      entityType: 'PHONE',
      value: '081277788899',
      category: 'fake_cs',
      description: 'Laporan sanggahan uji coba',
      reporterId: 'rep-dispute-1',
    });
    await ReportService.moderateReport(submitted.reportId, {
      status: 'APPROVED',
      moderatorId: 'admin-1',
      scoreDelta: 40,
    });
    expect((await repositories.entityRepo.findById(submitted.entityId)).riskScore).toBe(40);
    expect(await DisputeService.getEntityDisputeStatus(submitted.entityId)).toBe('NONE');

    // Open dispute
    const dispute = await DisputeService.submitDispute({
      entityType: 'PHONE',
      value: '081277788899',
      claimantContact: 'pemilik@tokoresmi.id',
      reason: 'Nomor ini adalah nomor resmi toko kami yang disalahpahami oleh pelapor.',
      evidenceRef: 'https://storage.example.invalid/evidence/nib-123.pdf',
    });
    expect(dispute.status).toBe('OPEN');
    expect(await DisputeService.getEntityDisputeStatus(submitted.entityId)).toBe('OPEN');

    // Transition to UNDER_REVIEW
    await DisputeService.resolveDispute(dispute.disputeId, {
      status: 'UNDER_REVIEW',
      adminNote: 'Sedang memverifikasi dokumen NIB',
      moderatorId: 'admin-1',
    });
    expect(await DisputeService.getEntityDisputeStatus(submitted.entityId)).toBe('UNDER_REVIEW');

    // Resolve as RESOLVED_CLEARED -> resets score from 40 to 0 with negative delta -40 in history
    const cleared = await DisputeService.resolveDispute(dispute.disputeId, {
      status: 'RESOLVED_CLEARED',
      adminNote: 'Dokumen resmi valid, laporan dinyatakan keliru',
      moderatorId: 'admin-1',
    });
    expect(cleared.dispute.status).toBe('RESOLVED_CLEARED');
    expect(cleared.scoreUpdate.previousScore).toBe(40);
    expect(cleared.scoreUpdate.delta).toBe(-40);
    expect(cleared.scoreUpdate.newScore).toBe(0);

    expect((await repositories.entityRepo.findById(submitted.entityId)).riskScore).toBe(0);
    expect(await DisputeService.getEntityDisputeStatus(submitted.entityId)).toBe('RESOLVED_CLEARED');

    const history = await ReportService.getScoreHistory(submitted.entityId);
    const clearedHistory = history.find((h) => h.source_type === 'DISPUTE_CLEARED');
    expect(clearedHistory).toBeDefined();
    expect(clearedHistory.delta).toBe(-40);
    expect(clearedHistory.new_score).toBe(0);
  });
});
