// services/historyService.js
/**
 * History Service — Delegated strictly through repositories/index.js (no direct DB access).
 */
const { historyRepo } = require('../repositories');

async function saveToHistory({ userHash, inputType, riskScore, result }) {
  try {
    await historyRepo.insert({
      userHash,
      inputType,
      riskScore,
      result,
    });
  } catch (err) {
    console.warn('saveToHistory: failed (non-critical):', err.message);
  }
}

module.exports = { saveToHistory };
