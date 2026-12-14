// services/entityCheckService.js
/**
 * EntityCheckService — Orchestrates POST /api/v1/entity/check
 *
 * Pipeline:
 *  1. Normalize PHONE or BANK_ACCOUNT via EntityNormalizer (400 on malformed input)
 *  2. Query local DB via entityRepo (strict repositories/ boundary)
 *  3. For BANK_ACCOUNT, query cached BankValidationService (ProviderRegistry; zero paid calls in tests)
 *  4. Compute rolling 1h/24h VelocityService & anti-bot CommunityConfidenceService
 *  5. Surface active dispute status via disputeRepo
 *  6. Build explainable, non-definitive Indonesian risk response (UU PDP & defamation safe)
 *  7. Record lookup asynchronously via non-blocking FraudDataCollector
 */

const { v4: uuidv4 } = require('uuid');
const { entityRepo, disputeRepo } = require('../repositories');
const EntityNormalizer = require('../utils/entityNormalizer');
const VelocityService = require('../velocity/VelocityService');
const CommunityConfidenceService = require('../trust/CommunityConfidenceService');
const FraudDataCollector = require('../data/FraudDataCollector');
const BankValidationService = require('./bankValidationService');
const MerchantService = require('./merchantService');
const { paidApiCallsEnabled } = require('../config/paidApiCalls');
const {
  scoreToRiskLabel,
  buildDisplayMessage,
  getDisputeUrl,
} = require('../utils/riskLabels');

class EntityCheckService {
  /**
   * Check a phone number or bank/e-wallet account and return the mandatory v1 response shape.
   * @param {{ type?: string, entityType?: string, value: string, bankCode?: string, actorId?: string, queryId?: string }} params
   */
  static async checkEntity({
    type,
    entityType,
    value,
    bankCode = null,
    actorId = null,
    queryId = null,
    localOnly = false,
  }) {
    const resolvedQueryId = queryId || uuidv4();

    // 1. Validate & normalize identifier (throws ValidationError 400 on malformed input)
    const normalized = EntityNormalizer.normalizeEntity({
      type: type || entityType,
      value,
      bankCode,
    });

    // 2. Fetch existing entity record if present
    const entity = await entityRepo.findByLookupHash(normalized.lookupHash);

    // 3. Bank account validation via cached ProviderRegistry (zero paid calls in test/unset key)
    let accountHolderName = entity?.accountHolderName || null;
    let nameValidated = Boolean(entity?.nameValidated);
    let validationCached = false;

    if (localOnly && normalized.type === 'BANK_ACCOUNT') {
      accountHolderName = null;
      nameValidated = false;
    }
    if (normalized.type === 'BANK_ACCOUNT' && !localOnly) {
      if (!paidApiCallsEnabled()) {
        accountHolderName = null;
        nameValidated = false;
      }
      const bankValidation = await BankValidationService.validateAccount({
        bankCode: normalized.bankCode,
        accountNumber: normalized.accountNumber,
        lookupHash: normalized.lookupHash,
      });

      validationCached = Boolean(bankValidation.cached);
      if (bankValidation.nameValidated && bankValidation.accountHolderName) {
        accountHolderName = bankValidation.accountHolderName;
        nameValidated = true;
        if (entity && (!entity.nameValidated || entity.accountHolderName !== accountHolderName)) {
          await entityRepo
            .updateAccountHolder(entity.id, { accountHolderName, nameValidated })
            .catch(() => {});
        }
      } else if (!nameValidated) {
        accountHolderName = bankValidation.accountHolderName || null;
        nameValidated = Boolean(bankValidation.nameValidated);
      }
    }

    // 4. Velocity, Community Confidence, and Dispute Status in parallel
    const entityId = entity ? entity.id : null;
    const [velocity, confidence, disputeStatus] = await Promise.all([
      VelocityService.evaluate(entityId),
      CommunityConfidenceService.evaluate(entityId),
      disputeRepo.getEntityDisputeStatus(entityId),
    ]);

    // 5. Explainable risk score & breakdown (never definitive scammer labels)
    const isDecayedAutoPhone = Boolean(entity?.recencyDecayed && (Number(entity?.approvedReportsCount) || 0) === 0);
    const isSocialPublicOnly = Boolean(
      entity &&
      entity.sourceName === 'social_public_x' &&
      (Number(entity.approvedReportsCount) || 0) === 0 &&
      !isDecayedAutoPhone
    );
    const baseScore = 0;
    const contentScore = 0;
    const reportsScore = entity && !isDecayedAutoPhone
      ? Math.max(0, Math.min(100, Number(entity.riskScore) || 0))
      : 0;
    const velocityScore = Number(velocity.score) || 0;

    const totalScore = Math.max(
      0,
      Math.min(100, baseScore + contentScore + reportsScore + velocityScore)
    );
    const riskLabel = scoreToRiskLabel(totalScore);
    let displayMessage = buildDisplayMessage(riskLabel, disputeStatus);
    if (isSocialPublicOnly) {
      const socialBase = 'Pernah disebut di beberapa laporan publik media sosial (belum terverifikasi resmi). Lakukan verifikasi mandiri melalui kanal resmi sebelum bertransaksi, atau ajukan sanggahan bila tidak sesuai.';
      displayMessage = disputeStatus === 'OPEN' || disputeStatus === 'UNDER_REVIEW'
        ? `${socialBase} Catatan: Entitas ini sedang dalam proses peninjauan sanggahan.`
        : disputeStatus === 'RESOLVED_CLEARED'
          ? `${socialBase} Catatan: Sanggahan sebelumnya telah ditinjau dan diselesaikan.`
          : socialBase;
    }
    const nowIso = new Date().toISOString();

    const response = {
      queryId: resolvedQueryId,
      entity: {
        type: normalized.type,
        bankCode: normalized.bankCode,
        maskedDisplay: normalized.maskedDisplay,
        accountHolderName,
        nameValidated,
        ...(isSocialPublicOnly
          ? {
              source: 'social_public_x',
              sourceLabel: 'Laporan Publik Media Sosial (Belum Terverifikasi)',
            }
          : {}),
      },
      risk: {
        score: totalScore,
        label: riskLabel,
        displayMessage,
        breakdown: {
          base: baseScore,
          content: contentScore,
          reports: reportsScore,
          velocity: velocityScore,
        },
      },
      velocity: {
        reportsLast24h: velocity.reportsLast24h,
        reportsLast1h: velocity.reportsLast1h,
        score: velocity.score,
        level: velocity.level,
        trend: velocity.trend,
        isAnomalous: velocity.isAnomalous,
      },
      confidence: {
        score: confidence.score,
        level: confidence.level,
        factors: {
          approvedReports: confidence.factors.approvedReports,
          uniqueReporters: confidence.factors.uniqueReporters,
          uniqueProvinces: confidence.factors.uniqueProvinces,
          botPenaltyApplied: confidence.factors.botPenaltyApplied,
        },
      },
      disputeStatus,
      dataFreshness: nowIso,
      actions: {
        canReport: true,
        disputeUrl: getDisputeUrl(),
      },
    };

    // 6. Non-blocking append-only lookup intelligence logging (never slows or fails request)
    const actorHash = actorId ? EntityNormalizer.computeScopedHash('actor', String(actorId)) : null;
    FraudDataCollector.recordLookupAsync({
      queryId: resolvedQueryId,
      entityId,
      entityType: normalized.type,
      lookupHash: normalized.lookupHash,
      riskScore: totalScore,
      riskLabel,
      cacheHit: validationCached,
      actorHash,
      metadata: {
        velocityLevel: velocity.level,
        confidenceLevel: confidence.level,
        disputeStatus,
      },
    });

    const merchant = ['PHONE', 'BANK_ACCOUNT'].includes(normalized.type)
      ? await MerchantService.lookup(normalized.lookupHash).catch(() => ({})) : {};
    return { ...response, ...merchant };
  }
}

module.exports = EntityCheckService;
