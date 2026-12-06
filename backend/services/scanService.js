// services/scanService.js
/**
 * ScanService — Local Rule-Engine Scanner (Beta Rp 0, Zero Gemini Free Tier).
 *
 * Enforces:
 *  - routes -> services -> repositories boundary
 *  - Zero raw media / PII transmission to Gemini Free Tier (UU PDP & Terms compliance)
 *  - Local Indonesian rule engine + SQLite entity lookup for messages and URLs
 */
const ScamAnalyzerService = require('./scamAnalyzerService');
const { historyRepo } = require('../repositories');
const { scoreToRiskLabel, buildDisplayMessage } = require('../utils/riskLabels');
const { UnprocessableEntityError } = require('../utils/errors');

const EXTRA_URL_RULES = [
  {
    code: 'URL_PUNYCODE_HOMOGRAPH',
    category: 'phishing',
    weight: 25,
    test: (url, domain) => /(?:^|\.)xn--/i.test(domain || url),
    explanation: 'Domain menggunakan punycode (xn--) yang kerap dipakai untuk meniru nama situs resmi.',
  },
  {
    code: 'URL_CREDENTIAL_USERINFO',
    category: 'phishing',
    weight: 30,
    test: (url) => /^https?:\/\/[^/\s]+@/i.test(url),
    explanation: 'URL menyertakan karakter "@" sebelum domain tujuan yang sering dipakai menyamarkan tautan.',
  },
  {
    code: 'URL_HTTP_INSECURE',
    category: 'phishing',
    weight: 10,
    test: (url) => /^http:\/\//i.test(url),
    explanation: 'Tautan tidak menggunakan enkripsi HTTPS.',
  },
];

function mapLegacyResponse(analysis, extraSignals = []) {
  const existingCodes = new Set((analysis.signals || []).map((s) => s.code));
  const mergedSignals = [...(analysis.signals || [])];
  let extraScore = 0;

  for (const sig of extraSignals) {
    if (!existingCodes.has(sig.code)) {
      mergedSignals.push(sig);
      extraScore += sig.weight;
    }
  }

  const finalScore = Math.max(0, Math.min(100, (analysis.risk?.score || 0) + extraScore));
  const label = scoreToRiskLabel(finalScore);
  const displayMessage = buildDisplayMessage(label, 'NONE');

  return {
    risk_score: finalScore,
    risk_level: label,
    label,
    displayMessage,
    summary: displayMessage,
    signals: mergedSignals,
    extractedEntities: analysis.extractedEntities || [],
    breakdown: {
      ...(analysis.risk?.breakdown || { base: 0, content: 0, reports: 0, velocity: 0 }),
      content: Math.min(100, (analysis.risk?.breakdown?.content || 0) + extraScore),
    },
    engine: 'local_rule_engine',
    dataFreshness: analysis.dataFreshness,
  };
}

class ScanService {
  static async scanMessage({ message, userHash }) {
    const analysis = await ScamAnalyzerService.analyzeText({
      text: message,
      source: 'message',
    });
    const result = mapLegacyResponse(analysis);

    if (userHash) {
      await historyRepo.insert({
        userHash,
        inputType: 'message',
        riskScore: result.risk_score,
        result,
      }).catch(() => {});
    }
    return result;
  }

  static async scanUrl({ url, domain, userHash }) {
    const analysis = await ScamAnalyzerService.analyzeText({
      text: String(url || '').trim(),
      source: 'url',
    });

    const extraSignals = [];
    for (const rule of EXTRA_URL_RULES) {
      if (rule.test(String(url || ''), String(domain || ''))) {
        extraSignals.push({
          code: rule.code,
          category: rule.category,
          weight: rule.weight,
          matchedSnippet: domain || '[url]',
          explanation: rule.explanation,
        });
      }
    }

    const result = mapLegacyResponse(analysis, extraSignals);
    if (userHash) {
      await historyRepo.insert({
        userHash,
        inputType: 'url',
        riskScore: result.risk_score,
        result,
      }).catch(() => {});
    }
    return result;
  }

  static async scanScreenshot() {
    throw new UnprocessableEntityError(
      'Pemindaian screenshot/gambar mentah dinonaktifkan pada Beta Rp 0 demi privasi UU PDP (tidak mengirim media mentah ke AI pihak ketiga). Salin dan tempel teks chat atau gunakan input suara Web PWA (id-ID).',
      'SCREENSHOT_UNSUPPORTED_BETA'
    );
  }
}

module.exports = ScanService;
