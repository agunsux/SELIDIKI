// services/legacyCheckService.js
/**
 * LegacyCheckService — Keeps legacy GET /api/v1/check/phone/:number and
 * GET /api/v1/check/account working while enforcing routes -> services -> repositories.
 */
const { phoneRepo, bankAccountRepo } = require('../repositories');
const { hashPhone, hashAccount } = require('../utils/crypto');
const { scoreToRiskLabel } = require('../utils/riskLabels');
const { ValidationError } = require('../utils/errors');

function maskPhone(phone) {
  if (phone.length <= 4) return phone;
  return phone.slice(0, 4) + '-xxxx-' + phone.slice(-4);
}

function maskAccount(account) {
  if (account.length <= 4) return account;
  return '*'.repeat(account.length - 4) + account.slice(-4);
}

class LegacyCheckService {
  static async checkPhone(number) {
    const cleaned = String(number || '').replace(/[^0-9]/g, '');
    if (cleaned.length < 8 || cleaned.length > 15) {
      throw new ValidationError('Nomor HP tidak valid', 'INVALID_PHONE');
    }

    const normalized = cleaned.startsWith('0')
      ? '62' + cleaned.slice(1)
      : cleaned.startsWith('62')
      ? cleaned
      : '62' + cleaned;

    const phoneHash = hashPhone(normalized);
    const profile = (await phoneRepo.findByHash(phoneHash)) || {
      riskScore: 0,
      reportsCount: 0,
      category: null,
      signals: [],
      lastActivity: null,
      firstReported: null,
    };

    return {
      phone_masked: '+62 ' + maskPhone(cleaned),
      phone_hash: phoneHash,
      risk_score: profile.riskScore,
      status: scoreToRiskLabel(profile.riskScore),
      reports_count: profile.reportsCount,
      category: profile.category,
      signals: profile.signals,
      last_activity: profile.lastActivity,
      first_reported: profile.firstReported,
    };
  }

  static async checkAccount(bank, account) {
    if (!bank || !account) {
      throw new ValidationError('Parameter "bank" dan "account" wajib diisi', 'INVALID_ACCOUNT');
    }

    const cleanAccount = String(account).replace(/[^0-9]/g, '');
    if (cleanAccount.length < 8 || cleanAccount.length > 20) {
      throw new ValidationError('Nomor rekening tidak valid', 'INVALID_ACCOUNT');
    }

    const upperBank = String(bank).toUpperCase();
    const accountHash = hashAccount(cleanAccount, upperBank);
    const profile = (await bankAccountRepo.findByHashAndBank(accountHash, upperBank)) || {
      riskScore: 0,
      reportsCount: 0,
      categories: [],
    };

    return {
      account_masked: maskAccount(cleanAccount),
      bank: upperBank,
      account_hash: accountHash,
      risk_score: profile.riskScore,
      status: scoreToRiskLabel(profile.riskScore),
      reports_count: profile.reportsCount,
      categories: profile.categories,
    };
  }
}

module.exports = LegacyCheckService;
