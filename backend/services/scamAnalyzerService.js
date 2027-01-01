// services/scamAnalyzerService.js
/**
 * ScamAnalyzerService — Indonesian Chat / OCR Scam Text Intelligence Engine
 *
 * Detects:
 *  - Phishing links & suspicious shorteners / typosquatted domains
 *  - OTP / PIN / CVV / password requests
 *  - Fake prizes / undian / giveaway lures
 *  - .APK malware invites (undangan nikah, resi paket, surat tilang)
 *  - Non-escrow DP pressure & COD refusal
 *  - Bank / OJK / Kominfo impersonation & artificial urgency
 *
 * Extracts embedded Indonesian phone numbers & bank/e-wallet accounts (masked + hashed),
 * enriches with local entity risk scores, and logs non-blocking fraud signals.
 */

const { v4: uuidv4 } = require('uuid');
const { entityRepo, threatIntelRepo } = require('../repositories');
const EntityNormalizer = require('../utils/entityNormalizer');
const FraudDataCollector = require('../data/FraudDataCollector');
const {
  scoreToRiskLabel,
  buildDisplayMessage,
  getDisputeUrl,
} = require('../utils/riskLabels');
const SocialEngineeringService = require('./socialEngineeringService');
const { ValidationError, UnprocessableEntityError } = require('../utils/errors');

const MAX_TEXT_LENGTH = 10000;

const SCAM_RULES = [
  {
    code: 'APK_MALWARE_LURE',
    category: 'apk_malware',
    weight: 35,
    patterns: [
      /\.apk\b/i,
      /\bfile\s+apk\b/i,
      /\binstall\s+(aplikasi|apk)\b/i,
      /\bundangan\s+(nikah|pernikahan|digital)\b/i,
      /\b(lihat|cek)\s+(foto\s+)?(paket|resi)\b/i,
      /\bsurat\s+tilang\b/i,
    ],
    explanation: 'Terdeteksi indikasi modus file .APK / undangan digital / resi paket yang sering disalahgunakan untuk pencurian data.',
  },
  {
    code: 'OTP_PIN_REQUEST',
    category: 'social_engineering',
    weight: 35,
    patterns: [
      /\bkode\s*otp\b/i,
      /\botp\b/i,
      /\bpin\s*(atm|mbanking|m-banking|brimo|livin|bca|dana|ovo|gopay)\b/i,
      /\b(cvv|cvc)\b/i,
      /\b(kirim|berikan|sebutkan|masukkan)\s+(kode\s+)?(verifikasi|rahasia|pin|password)\b/i,
    ],
    explanation: 'Terdeteksi permintaan kode OTP, PIN, CVV, atau kredensial rahasia. Institusi resmi tidak pernah meminta data ini.',
  },
  {
    code: 'PHISHING_LINK',
    category: 'phishing',
    weight: 25,
    patterns: [
      /https?:\/\/[^\s]*\.(xyz|top|site|click|icu|buzz|info|tk|ml|ga|cf)\b/i,
      /https?:\/\/(bit\.ly|tinyurl\.com|s\.id|cutt\.ly|shorturl\.at|rebrand\.ly)\/[^\s]+/i,
      /https?:\/\/\d{1,3}(?:\.\d{1,3}){3}[^\s]*/i,
      /https?:\/\/[^\s]*(verifikasi|blokir|tarif|hadiah|claim|klaim|login|update)[^\s]*/i,
      /\bklik\s+(link|tautan)\s+(berikut|ini|di\s*bawah)\b/i,
    ],
    explanation: 'Terdeteksi tautan mencurigakan atau pemendek URL yang berpotensi mengarah ke halaman phishing.',
  },
  {
    code: 'FAKE_PRIZE',
    category: 'fake_prize',
    weight: 25,
    patterns: [
      /\bselamat\s+(anda\s+)?(menang|terpilih|mendapatkan)\b/i,
      /\bpemenang\s+(undian|hadiah|giveaway)\b/i,
      /\bklaim\s+hadiah\b/i,
      /\bhadiah\s+(uang\s+tunai|mobil|motor|juta|miliar)\b/i,
      /\bbiaya\s+(admin|pajak)\s+(hadiah|pemenang|pencairan)\b/i,
      /\bdana\s+kaget\b.*\b(klik|klaim|transfer)\b/i,
    ],
    explanation: 'Terdeteksi pola klaim hadiah atau undian tidak terverifikasi yang sering digunakan dalam modus penipuan.',
  },
  {
    code: 'PAID_TASK_COMMISSION_SCAM',
    category: 'fake_investment',
    weight: 25,
    patterns: [
      /\b(tugas\s+(berbayar|harian|online|like|subscribe|follow)|misi\s+(top\s*-?up|deposit|komisi))\b/i,
      /\b(like\s*(?:&|dan|\/)\s*subscribe|komisi\s+(harian|instan|cair|besar)|gaji\s+harian)\b/i,
      /\b(profit|untung|cuan)\s+(pasti|dijamin|tetap|instan|\d+%)\b/i,
      /\b(investasi\s+titip\s+dana|robot\s+trading|gandakan\s+uang)\b/i,
    ],
    explanation: 'Terdeteksi pola tawaran komisi mudah, tugas like/subscribe berbayar, misi top-up, atau janji profit pasti yang umum dipakai dalam skema penipuan bertahap.',
  },
  {
    code: 'TASK_DRAMA_WALK_TO_EARN',
    category: 'fake_investment',
    weight: 30,
    patterns: [
      /\b(?:nonton|menonton|review)\s+(?:drama\s+(?:china|cina|korea|pendek)|dracin)\b/i,
      /\bwalk[\s\-]*to[\s\-]*earn\b/i,
      /\b(?:jalan\s+kaki|langkah\s+harian)\s+(?:dibayar|berhadiah|dapat\s+uang|cair)\b/i,
      /\b(?:tugas|misi)\s+(?:tebak\s+gambar|nonton\s+drama|dracin|deposit)\b/i,
    ],
    explanation: 'Terdeteksi pola tugas deposit berkedok menonton drama China (dracin), walk-to-earn, atau tebak gambar berimbalan (peringatan Satgas PASTI OJK akhir 2026).',
  },
  {
    code: 'FAKE_OJK_PROCESSING_CLAIM',
    category: 'illegal_loan',
    weight: 25,
    patterns: [
      /\bizin\s+ojk\s+(?:sedang|dalam)\s+(?:di)?proses\b/i,
      /\b(?:sedang|dalam)\s+proses\s+(?:perizinan|izin|verifikasi|terdaftar)\s+ojk\b/i,
      /\bpengurusan\s+izin\s+(?:di\s+)?ojk\b/i,
    ],
    explanation: 'Terdeteksi klaim "izin OJK sedang diproses". Satgas PASTI menegaskan entitas yang belum resmi berizin tidak boleh menghimpun dana atau memasarkan produk.',
  },
  {
    code: 'FAKE_IPO_SHARE_ALLOCATION',
    category: 'fake_investment',
    weight: 30,
    patterns: [
      /\b(?:alokasi|jatah|lot|kuota)\s+(?:saham|ipo)\b/i,
      /\bipo\s+(?:khusus|eksklusif|vip|institusi|pasti\s+cair|tanpa\s+undi)\b/i,
      /\b(?:beli|pesan)\s+saham\s+(?:ipo|perdana)\s+(?:lewat|via)\s+(?:aplikasi|link|grup|wa|telegram)\b/i,
    ],
    explanation: 'Terdeteksi pola tawaran alokasi saham atau IPO fiktif di luar sistem resmi e-IPO Bursa Efek Indonesia / sekuritas berizin.',
  },
  {
    code: 'FAKE_COOP_SHARIA_FIXED_RETURN',
    category: 'fake_investment',
    weight: 30,
    patterns: [
      /\b(?:koperasi|ksp|kspps|syariah|modal\s+usaha)\b[\s\S]{0,80}\b(?:imbal\s*hasil|profit|bunga|bagi\s*hasil|return|keuntungan)\s+(?:pasti|tetap|dijamin)?\s*(?:2\d|3\d|4\d|5\d)%/i,
      /\b(?:imbal\s*hasil|profit|return|bagi\s*hasil)\s+(?:pasti|tetap|dijamin)?\s*(?:2\d|3\d|4\d|5\d)%\s*(?:dalam|per)\s*(?:\d+\s*(?:hari|minggu)|10\s*[\-–]\s*15\s*hari)\b/i,
      /\b(?:koperasi|syariah)\b[\s\S]{0,60}\b(?:10\s*[\-–]\s*15\s*hari|modal\s+usaha\s+pasti)\b/i,
    ],
    explanation: 'Terdeteksi pencatutan nama Koperasi atau label Syariah dengan janji imbal hasil tetap tinggi (20%–35%+ dalam hitungan hari) tanpa dasar usaha wajar.',
  },
  {
    code: 'CORPORATE_BANKING_OTP_PHISHING',
    category: 'phishing',
    weight: 35,
    patterns: [
      /\b(?:corporate\s*banking|perbankan\s*bisnis|bisnis\s*banking|mcm|qlola|kopra|klikbisnis|keybca\s*bisnis|token\s*bisnis)\b[\s\S]{0,80}\b(?:otp|pin|token|verifikasi|login|aktivasi|blokir|update|perbarui)\b/i,
      /\b(?:otp|kode\s+token|appli\s*[12]|respon\s*token)\s+(?:corporate|bisnis|perusahaan|payroll|giro)\b/i,
    ],
    explanation: 'Terdeteksi indikasi phishing OTP/token pada layanan perbankan bisnis (corporate banking). Jangan masukkan kode respons token pada tautan eksternal.',
  },
  {
    code: 'NON_ESCROW_DP_PRESSURE_COD_REFUSAL',
    category: 'marketplace_scam',
    weight: 25,
    patterns: [
      /\b(wajib|harus)\s+dp\b/i,
      /\bdp\s+(dulu|duluan|minimal|sekarang|50%)\b/i,
      /\b(tidak\s+bisa|tolak|no|anti|tanpa)\s+cod\b/i,
      /\b(tanpa|no|tidak\s+terima)\s+(rekber|escrow|aplikasi)\b/i,
      /\b(transfer|tf)\s+langsung\b/i,
      /\btransaksi\s+di\s+luar\s+(aplikasi|tokopedia|shopee|bukalapak)\b/i,
    ],
    explanation: 'Terdeteksi tekanan pembayaran DP di luar rekening bersama (escrow) atau penolakan COD.',
  },
  {
    code: 'URGENCY_IMPERSONATION',
    category: 'impersonation',
    weight: 15,
    patterns: [
      /\b(rekening|akun)\s+(anda\s+)?akan\s+diblokir\b/i,
      /\b(perubahan|kenaikan)\s+tarif\s+(transaksi|transfer)\b/i,
      /\b(segera|darurat|batas\s+waktu|dalam\s+1x24\s+jam|hangus)\b/i,
      /\b(cs\s+resmi|pihak\s+bank|petugas\s+ojk|admin\s+resmi)\b/i,
    ],
    explanation: 'Terdeteksi bahasa urgensi atau klaim impersonasi institusi resmi untuk menekan keputusan cepat.',
  },
];

const BANK_EXTRACTION_REGEX =
  /\b(BCA|BRI|BNI|MANDIRI|BSI|BTN|CIMB|PERMATA|SEABANK|JAGO|NEO|BLU|DANAMON|OCBC|PANIN|MEGA|DANA|OVO|GOPAY|GO-PAY|SHOPEEPAY|SPAY|LINKAJA)\b[\s:\-\/#]*(?:no\.?\s*rek(?:ening)?|rek(?:ening)?|a\/n|nomor)?[\s:\-\/#]*(\d[\d\s\-]{5,22}\d)/gi;

const PHONE_EXTRACTION_REGEX = /(?<!\d)(?:\+62|62|0)8[\d\s\-\.]{7,15}\d(?!\d)/g;

class ScamAnalyzerService {
  /**
   * Extract normalized Indonesian bank/e-wallet accounts and phone numbers from free-form text.
   * Single source of truth reused by analyzeText() and BotAssistantService (in-memory only).
   * @param {string} rawText
   * @returns {Array<{ type: 'PHONE'|'BANK_ACCOUNT', canonical: string, bankCode: string|null, accountNumber?: string, lookupHash: string, maskedDisplay: string }>}
   */
  static extractNormalizedEntities(rawText) {
    if (typeof rawText !== 'string' || rawText.trim().length === 0) return [];

    const extractedMap = new Map();

    // 1. Bank / E-wallet accounts first
    const bankDigitsSeen = new Set();
    let bankMatch;
    BANK_EXTRACTION_REGEX.lastIndex = 0;
    while ((bankMatch = BANK_EXTRACTION_REGEX.exec(rawText)) !== null) {
      const rawBank = bankMatch[1];
      const rawDigits = bankMatch[2];
      try {
        const normalized = EntityNormalizer.normalizeBankAccount(rawDigits, rawBank);
        bankDigitsSeen.add(normalized.accountNumber);
        if (!extractedMap.has(normalized.lookupHash)) {
          extractedMap.set(normalized.lookupHash, normalized);
        }
      } catch {
        // Ignore non-valid candidate
      }
    }

    // 2. Phone numbers (skip numbers already captured as e-wallet account numbers unless distinct)
    let phoneMatch;
    PHONE_EXTRACTION_REGEX.lastIndex = 0;
    while ((phoneMatch = PHONE_EXTRACTION_REGEX.exec(rawText)) !== null) {
      const candidate = phoneMatch[0].trim();
      const digitsOnly = candidate.replace(/\D/g, '');
      if (bankDigitsSeen.has(digitsOnly)) {
        continue;
      }
      try {
        const normalized = EntityNormalizer.normalizePhone(candidate);
        if (!extractedMap.has(normalized.lookupHash)) {
          extractedMap.set(normalized.lookupHash, normalized);
        }
      } catch {
        // Ignore invalid phone candidate
      }
    }

    return Array.from(extractedMap.values());
  }

  /**
   * Analyze Indonesian chat/OCR text for scam patterns and extract embedded phone/bank entities.
   * @param {{ text?: string, message?: string, source?: string, queryId?: string }} params
   */
  static async analyzeText({ text, message, source = 'chat', queryId = null } = {}) {
    const rawText = text !== undefined ? text : message;
    if (typeof rawText !== 'string' || rawText.trim().length === 0) {
      throw new ValidationError('Field "text" wajib diisi dan tidak boleh kosong', 'MISSING_TEXT');
    }
    if (rawText.length > MAX_TEXT_LENGTH) {
      throw new UnprocessableEntityError(
        `Teks terlalu panjang (maksimal ${MAX_TEXT_LENGTH} karakter)`,
        'TEXT_TOO_LONG'
      );
    }

    const resolvedQueryId = queryId || uuidv4();
    const signals = [];
    let contentScore = 0;

    for (const rule of SCAM_RULES) {
      let matched = null;
      for (const regex of rule.patterns) {
        const match = rawText.match(regex);
        if (match) {
          matched = match[0];
          break;
        }
      }
      if (matched) {
        contentScore += rule.weight;
        signals.push({
          code: rule.code,
          category: rule.category,
          weight: rule.weight,
          matchedSnippet: EntityNormalizer.redactForLogs(matched),
          explanation: rule.explanation,
        });
      }
    }

    contentScore = Math.min(100, contentScore);

    // Enrich with local SQLite threat-intel match if message contains a known malicious URL/domain
    const urlMatches = rawText.match(/(?:hxxps?:\/\/|https?:\/\/)[^\s<>"']+/gi) || [];
    for (const rawUrl of urlMatches.slice(0, 3)) {
      try {
        const normUrl = EntityNormalizer.normalizeUrlOrDomain(rawUrl.replace(/[),.;!?]+$/, ''));
        const threatHits = await threatIntelRepo
          .findByUrlOrDomain({ lookupHash: normUrl.lookupHash, domain: normUrl.domain, limit: 1 })
          .catch(() => []);
        if (threatHits.length > 0) {
          const hit = threatHits[0];
          const weight = 40;
          contentScore = Math.min(100, contentScore + weight);
          signals.push({
            code: 'THREAT_INTEL_URL_MATCH',
            category: hit.primaryCategory || 'phishing_url',
            weight,
            matchedSnippet: normUrl.domain,
            explanation: `Tautan cocok dengan indikator ancaman publik terindeks (${hit.sourceName}). Hindari membuka tautan atau mengisi data rahasia.`,
          });
          break;
        }
      } catch {
        // Ignore non-URL token
      }
    }

    // Extract embedded bank/e-wallet accounts and phone numbers
    const normalizedEntities = ScamAnalyzerService.extractNormalizedEntities(rawText);

    // Enrich extracted entities with existing DB risk score (read-only lookup)
    const extractedEntities = [];
    let maxLinkedEntityReportScore = 0;

    for (const norm of normalizedEntities) {
      const dbEntity = await entityRepo.findByLookupHash(norm.lookupHash).catch(() => null);
      const entityRiskScore = dbEntity ? dbEntity.riskScore : 0;
      if (entityRiskScore > maxLinkedEntityReportScore) {
        maxLinkedEntityReportScore = entityRiskScore;
      }
      extractedEntities.push({
        type: norm.type,
        bankCode: norm.bankCode,
        maskedDisplay: norm.maskedDisplay,
        lookupHash: norm.lookupHash,
        knownRiskScore: entityRiskScore,
        knownRiskLabel: scoreToRiskLabel(entityRiskScore),
      });
    }

    const baseScore = 0;
    const reportsScore = maxLinkedEntityReportScore;
    const velocityScore = 0;
    const totalScore = Math.max(
      0,
      Math.min(100, baseScore + contentScore + reportsScore + velocityScore)
    );
    const label = scoreToRiskLabel(totalScore);
    const displayMessage = buildDisplayMessage(label, 'NONE');
    const seExplanation = SocialEngineeringService.analyze({
      text: rawText,
      signals,
      riskScore: totalScore,
    });
    const nowIso = new Date().toISOString();

    // Non-blocking append-only fraud signal logging (store text hash only, never raw PII text)
    const textHash = EntityNormalizer.computeScopedHash('scam_text', rawText.trim());
    FraudDataCollector.recordFraudSignalAsync({
      queryId: resolvedQueryId,
      signalType: signals.length > 0 ? signals[0].code : 'CLEAN_TEXT',
      source: String(source || 'chat'),
      riskScore: totalScore,
      extractedEntities: extractedEntities.map((e) => ({
        type: e.type,
        bankCode: e.bankCode,
        lookupHash: e.lookupHash,
      })),
      signals: signals.map((s) => ({ code: s.code, category: s.category, weight: s.weight })),
      textHash,
    });

    return {
      queryId: resolvedQueryId,
      source: String(source || 'chat'),
      risk: {
        score: totalScore,
        label,
        displayMessage,
        breakdown: {
          base: baseScore,
          content: contentScore,
          reports: reportsScore,
          velocity: velocityScore,
        },
      },
      signals,
      tactics: seExplanation.tactics,
      nextSteps: seExplanation.nextSteps,
      officialEscalationLinks: seExplanation.officialEscalationLinks,
      extractedEntities,
      dataFreshness: nowIso,
      actions: {
        canReport: true,
        disputeUrl: getDisputeUrl(),
      },
    };
  }
}

ScamAnalyzerService.analyzeMessage = ScamAnalyzerService.analyzeText;

module.exports = ScamAnalyzerService;
