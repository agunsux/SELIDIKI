// services/preTransferCheckService.js
/**
 * PreTransferCheckService — Unified Indonesian Pre-Transfer Risk Shield (v1.14)
 *
 * Simultaneously checks:
 *  1. Bank account HMAC-SHA256 hash against local SQLite reports + velocity + confidence + disputes
 *  2. Optional phone number HMAC-SHA256 hash against local SQLite reports
 *  3. Active Verified Sellers (/v/[slug]) matching bank account or phone hash
 *  4. Optional neutral account holder name validation adapter (Rp 0 graceful skip when unset)
 *  5. Optional context note / chat snippet via SocialEngineeringService & ScamAnalyzerService
 *
 * Always uses neutral status language for unreported entities ("Belum ada laporan tercatat — tetap waspada").
 */
const { v4: uuidv4 } = require('uuid');
const EntityNormalizer = require('../utils/entityNormalizer');
const EntityCheckService = require('./entityCheckService');
const AccountValidationService = require('./accountValidationService');
const VerifiedSellerService = require('./verifiedSellerService');
const ScamAnalyzerService = require('./scamAnalyzerService');
const SocialEngineeringService = require('./socialEngineeringService');
const { scoreToRiskLabel, buildDisplayMessage, getDisputeUrl } = require('../utils/riskLabels');
const { ValidationError } = require('../utils/errors');

class PreTransferCheckService {
  static async check({
    bankCode,
    accountNumber,
    phoneNumber = null,
    sellerName = null,
    contextNote = null,
    actorId = null,
    queryId = null,
    validationEnv = process.env,
    validationFetchImpl = null,
  } = {}) {
    if (!bankCode || !accountNumber) {
      throw new ValidationError('Bank tujuan dan nomor rekening wajib diisi.', 'MISSING_BANK_ACCOUNT');
    }

    const resolvedQueryId = queryId || uuidv4();
    const normBank = EntityNormalizer.normalizeBankAccount(accountNumber, bankCode);
    const cleanPhoneRaw = typeof phoneNumber === 'string' ? phoneNumber.trim() : '';
    const normPhone = cleanPhoneRaw ? EntityNormalizer.normalizePhone(cleanPhoneRaw) : null;
    const cleanSellerName = typeof sellerName === 'string' ? sellerName.trim().slice(0, 120) : null;
    const cleanContext = typeof contextNote === 'string' ? contextNote.trim().slice(0, 4000) : '';

    const hashes = [normBank.lookupHash];
    if (normPhone) hashes.push(normPhone.lookupHash);

    const [bankCheck, phoneCheck, verifiedSellerMatches, accountValidation, contextAnalysis] = await Promise.all([
      EntityCheckService.checkEntity({
        type: 'BANK_ACCOUNT',
        value: normBank.accountNumber,
        bankCode: normBank.bankCode,
        actorId,
        queryId: resolvedQueryId,
        localOnly: true,
      }),
      normPhone
        ? EntityCheckService.checkEntity({
            type: 'PHONE',
            value: normPhone.canonical,
            actorId,
            queryId: resolvedQueryId,
            localOnly: true,
          })
        : Promise.resolve(null),
      VerifiedSellerService.findActiveMatchesByHashes(hashes).catch(() => []),
      AccountValidationService.validateAndCompare({
        bankCode: normBank.bankCode,
        accountNumber: normBank.accountNumber,
        lookupHash: normBank.lookupHash,
        sellerName: cleanSellerName,
        env: validationEnv,
        fetchImpl: validationFetchImpl,
      }),
      cleanContext
        ? ScamAnalyzerService.analyzeText({
            text: cleanContext,
            source: 'pre_transfer',
            queryId: resolvedQueryId,
          }).catch(() => null)
        : Promise.resolve(null),
    ]);

    const bankScore = Number(bankCheck?.risk?.score || 0);
    const phoneScore = Number(phoneCheck?.risk?.score || 0);
    const contextScore = Number(contextAnalysis?.risk?.score || 0);
    const maxScore = Math.max(bankScore, phoneScore, contextScore);
    const overallLabel = scoreToRiskLabel(maxScore);

    const effectiveDispute =
      bankCheck?.disputeStatus && bankCheck.disputeStatus !== 'NONE'
        ? bankCheck.disputeStatus
        : phoneCheck?.disputeStatus || 'NONE';

    const displayMessage = buildDisplayMessage(overallLabel, effectiveDispute);

    // Combine social engineering insights deterministically (zero accusation for account name mismatch)
    const seResult = SocialEngineeringService.analyze({
      text: cleanContext,
      signals: contextAnalysis?.signals || [],
      riskScore: maxScore,
    });

    const verifiedSeller = verifiedSellerMatches.length > 0 ? verifiedSellerMatches[0] : null;
    const nowIso = new Date().toISOString();

    return {
      queryId: resolvedQueryId,
      checkedAt: nowIso,
      risk: {
        score: maxScore,
        label: overallLabel,
        displayMessage,
        breakdown: {
          base: 0,
          content: contextScore,
          reports: Math.max(
            Number(bankCheck?.risk?.breakdown?.reports || 0),
            Number(phoneCheck?.risk?.breakdown?.reports || 0)
          ),
          velocity: Math.max(
            Number(bankCheck?.risk?.breakdown?.velocity || 0),
            Number(phoneCheck?.risk?.breakdown?.velocity || 0)
          ),
        },
      },
      bankAccount: {
        bankCode: normBank.bankCode,
        maskedDisplay: normBank.maskedDisplay,
        riskScore: bankScore,
        riskLabel: bankCheck.risk.label,
        velocity: bankCheck.velocity,
        confidence: bankCheck.confidence,
        disputeStatus: bankCheck.disputeStatus,
      },
      phone: phoneCheck
        ? {
            maskedDisplay: normPhone.maskedDisplay,
            riskScore: phoneScore,
            riskLabel: phoneCheck.risk.label,
            velocity: phoneCheck.velocity,
            confidence: phoneCheck.confidence,
            disputeStatus: phoneCheck.disputeStatus,
          }
        : null,
      accountValidation,
      verifiedSeller,
      legacyMerchant: bankCheck.verified_merchant || phoneCheck?.verified_merchant || null,
      contextSignals: contextAnalysis?.signals || [],
      tactics: seResult.tactics,
      nextSteps: seResult.nextSteps,
      officialEscalationLinks: seResult.officialEscalationLinks,
      actions: {
        canReport: true,
        disputeUrl: getDisputeUrl(),
      },
      disclaimer:
        'Hasil ini merupakan indikasi berbasis data yang tersedia (bukan vonis hukum atau jaminan mutlak). Perbedaan nama pemilik rekening bersifat informasi netral.',
    };
  }
}

module.exports = PreTransferCheckService;
