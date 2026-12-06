// utils/riskLabels.js
/**
 * Non-Definitive Risk Language Policy (UU PDP & Defamation Safety).
 * Never emits definitive criminal accusation labels.
 * Only uses tiered risk states backed by explainable breakdowns and dispute links.
 */

const { normalizeOrigin, parseCorsOrigins } = require('./corsOrigins');

const RISK_LABELS = Object.freeze({
  BELUM_ADA_LAPORAN: 'BELUM_ADA_LAPORAN',
  PERLU_DIWASPADAI: 'PERLU_DIWASPADAI',
  INDIKASI_RISIKO: 'INDIKASI_RISIKO',
  RISIKO_TINGGI: 'RISIKO_TINGGI',
});

function getDisputeUrl(env = process.env) {
  const explicit = env.SELIDIKI_DISPUTE_URL?.trim();
  if (explicit) return explicit;
  const appBase = normalizeOrigin(env.APP_BASE_URL) || normalizeOrigin(env.SELIDIKI_SITE_URL);
  if (appBase) return `${appBase}/sanggah`;
  const httpsCors = parseCorsOrigins(env.CORS_ORIGIN, env.NODE_ENV).find((origin) => origin.startsWith('https://'));
  if (httpsCors) return `${httpsCors}/sanggah`;
  return '/sanggah';
}

const DISPUTE_URL = getDisputeUrl();

/**
 * Map a numeric risk score [0, 100] to a tiered non-definitive risk label.
 * @param {number} score
 * @returns {'BELUM_ADA_LAPORAN'|'PERLU_DIWASPADAI'|'INDIKASI_RISIKO'|'RISIKO_TINGGI'}
 */
function scoreToRiskLabel(score) {
  const numeric = Number.isFinite(Number(score)) ? Number(score) : 0;
  const clamped = Math.max(0, Math.min(100, numeric));
  if (clamped <= 0) return RISK_LABELS.BELUM_ADA_LAPORAN;
  if (clamped <= 39) return RISK_LABELS.PERLU_DIWASPADAI;
  if (clamped <= 69) return RISK_LABELS.INDIKASI_RISIKO;
  return RISK_LABELS.RISIKO_TINGGI;
}

/**
 * Build a non-definitive Indonesian display message for a risk label and dispute state.
 * @param {string} label
 * @param {string} [disputeStatus='NONE']
 * @returns {string}
 */
function buildDisplayMessage(label, disputeStatus = 'NONE') {
  let base;
  switch (label) {
    case RISK_LABELS.RISIKO_TINGGI:
      base = 'Terdeteksi tingkat risiko tinggi berdasarkan akumulasi laporan komunitas terverifikasi dan pola aktivitas. Sangat disarankan menunda transaksi dan melakukan verifikasi melalui kanal resmi.';
      break;
    case RISK_LABELS.INDIKASI_RISIKO:
      base = 'Terdeteksi beberapa indikasi risiko dari laporan komunitas terverifikasi. Disarankan berhati-hati dan memverifikasi identitas pihak terkait melalui kanal resmi sebelum bertransaksi.';
      break;
    case RISK_LABELS.PERLU_DIWASPADAI:
      base = 'Terdapat indikator awal yang perlu diwaspadai berdasarkan data yang tersedia. Pastikan verifikasi mandiri dan gunakan metode pembayaran yang aman.';
      break;
    case RISK_LABELS.BELUM_ADA_LAPORAN:
    default:
      base = 'Belum ada laporan tercatat — tetap waspada. Lakukan verifikasi mandiri melalui kanal resmi sebelum bertransaksi.';
      break;
  }

  if (disputeStatus === 'OPEN' || disputeStatus === 'UNDER_REVIEW') {
    return `${base} Catatan: Entitas ini sedang dalam proses peninjauan sanggahan.`;
  }
  if (disputeStatus === 'RESOLVED_CLEARED') {
    return `${base} Catatan: Sanggahan sebelumnya telah ditinjau dan diselesaikan.`;
  }
  return base;
}

module.exports = {
  RISK_LABELS,
  DISPUTE_URL,
  getDisputeUrl,
  scoreToRiskLabel,
  buildDisplayMessage,
};
