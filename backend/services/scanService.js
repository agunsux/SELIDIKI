// services/scanService.js
/**
 * ScanService — Orchestrates AI scanning and optional scan history logging.
 * Enforces routes -> services -> repositories boundary.
 */
const { analyzeWithGemini } = require('./aiEngine');
const { historyRepo } = require('../repositories');

class ScanService {
  static async scanMessage({ message, userHash }) {
    const result = await analyzeWithGemini({ input: message, type: 'message' });
    if (userHash) {
      await historyRepo.insert({
        userHash,
        inputType: 'message',
        riskScore: result.risk_score,
        result,
      });
    }
    return result;
  }

  static async scanUrl({ url, domain, userHash }) {
    const result = await analyzeWithGemini({ input: url, type: 'url', domain });
    if (userHash) {
      await historyRepo.insert({
        userHash,
        inputType: 'url',
        riskScore: result.risk_score,
        result,
      });
    }
    return result;
  }

  static async scanScreenshot({ imageBase64, userHash }) {
    const result = await analyzeWithGemini({
      input: imageBase64,
      type: 'screenshot',
      isImage: true,
    });
    if (userHash) {
      await historyRepo.insert({
        userHash,
        inputType: 'screenshot',
        riskScore: result.risk_score,
        result,
      });
    }
    return result;
  }
}

module.exports = ScanService;
