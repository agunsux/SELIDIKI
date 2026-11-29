// services/fraudGraph.js
/**
 * FraudGraph Service — Delegated strictly through repositories/index.js (no direct DB access).
 */
const { phoneRepo, bankAccountRepo, reportRepo } = require('../repositories');
const logger = require('../utils/logger');

async function getPhoneProfile(phoneHash) {
  try {
    const profile = await phoneRepo.findByHash(phoneHash);
    if (!profile) {
      return {
        risk_score: 0,
        reports_count: 0,
        category: null,
        signals: [],
        last_activity: null,
        first_reported: null,
      };
    }
    return {
      risk_score: profile.riskScore || 0,
      reports_count: profile.reportsCount || 0,
      category: profile.category || null,
      signals: profile.signals || [],
      last_activity: profile.lastActivity || null,
      first_reported: profile.firstReported || null,
    };
  } catch {
    logger.error('getPhoneProfile failed');
    return { risk_score: 0, reports_count: 0, category: null, signals: [] };
  }
}

async function getAccountProfile(accountHash, bankCode) {
  try {
    const profile = await bankAccountRepo.findByHashAndBank(accountHash, bankCode);
    if (!profile) {
      return { risk_score: 0, reports_count: 0, categories: [] };
    }
    return {
      risk_score: profile.riskScore || 0,
      reports_count: profile.reportsCount || 0,
      categories: profile.categories || [],
    };
  } catch {
    logger.error('getAccountProfile failed');
    return { risk_score: 0, reports_count: 0, categories: [] };
  }
}

async function createFraudReport(reportData) {
  return reportRepo.insert(reportData);
}

async function getTrendingReports({ limit = 10, category }) {
  try {
    return await reportRepo.findTrending({ limit, category });
  } catch {
    logger.error('getTrendingReports failed');
    return [];
  }
}

module.exports = { getPhoneProfile, getAccountProfile, createFraudReport, getTrendingReports };
