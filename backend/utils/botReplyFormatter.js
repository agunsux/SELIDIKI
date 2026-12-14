// utils/botReplyFormatter.js
/**
 * Compact Plain-Text Indonesian Reply Formatter for Telegram & WhatsApp Cloud API.
 *
 * - Strictly plain text (compatible with both Telegram and WhatsApp; zero broken Markdown escaping)
 * - Enforces <= 1,200 characters per reply
 * - Strictly non-definitive risk language (UU PDP & defamation safety)
 * - Always includes non-definitive disclaimer and deep links (/check, /lapor, /sanggah)
 */
const { normalizeOrigin, parseCorsOrigins } = require('./corsOrigins');
const { scoreToRiskLabel } = require('./riskLabels');

const MAX_REPLY_LENGTH = 1200;
const DEFAULT_SITE_URL = 'https://selidiki-check.vercel.app';

const DISCLAIMER =
  'Catatan: Hasil ini merupakan indikator risiko berbasis laporan & pola, bukan vonis hukum.';

const SIGNAL_LABELS = Object.freeze({
  APK_MALWARE_LURE: 'Lampiran .APK / undangan / resi palsu',
  OTP_PIN_REQUEST: 'Permintaan kode OTP, PIN, atau kredensial rahasia',
  PHISHING_LINK: 'Tautan mencurigakan / pemendek URL',
  FAKE_PRIZE: 'Iming-iming hadiah / undian tidak terverifikasi',
  NON_ESCROW_DP_PRESSURE_COD_REFUSAL: 'Desakan DP langsung / penolakan COD & rekber',
  URGENCY_IMPERSONATION: 'Tekanan urgensi atau penyamaran pihak resmi',
});

const CONFIDENCE_LABELS = Object.freeze({
  NONE: 'Belum ada',
  LOW: 'Rendah',
  MEDIUM: 'Sedang',
  HIGH: 'Tinggi',
  VERY_HIGH: 'Sangat tinggi',
});

const VELOCITY_LABELS = Object.freeze({
  NORMAL: 'Normal',
  ELEVATED: 'Meningkat',
  HIGH: 'Tinggi',
  CRITICAL: 'Sangat tinggi',
});

const DISPUTE_LABELS = Object.freeze({
  OPEN: 'Sedang ada sanggahan terbuka',
  UNDER_REVIEW: 'Sanggahan dalam peninjauan',
  RESOLVED_CLEARED: 'Sanggahan sebelumnya telah dikoreksi',
});

function resolvePublicSiteUrl(env = process.env) {
  const candidates = [env.PUBLIC_SITE_URL, env.APP_BASE_URL, env.SELIDIKI_SITE_URL];
  for (const raw of candidates) {
    const origin = normalizeOrigin(raw);
    if (origin) return origin;
  }
  const httpsCors = parseCorsOrigins(env.CORS_ORIGIN, env.NODE_ENV).find((o) =>
    o.startsWith('https://')
  );
  if (httpsCors) return httpsCors;
  return DEFAULT_SITE_URL;
}

function clampReply(text) {
  const clean = String(text || '').trim();
  if (clean.length <= MAX_REPLY_LENGTH) return clean;
  return `${clean.slice(0, MAX_REPLY_LENGTH - 3).trimEnd()}...`;
}

function formatFooterLinks(siteUrl) {
  return [
    DISCLAIMER,
    `Cek lengkap: ${siteUrl}/check`,
    `Lapor: ${siteUrl}/lapor | Sanggah: ${siteUrl}/sanggah`,
  ].join('\n');
}

function formatQuotaLine(channel, quotaInfo) {
  if (String(channel).toUpperCase() !== 'WHATSAPP' || !quotaInfo) return null;
  return `Sisa kuota gratis bulan ini: ${quotaInfo.remaining}/${quotaInfo.limit}`;
}

function formatHelpReply({ siteUrl = resolvePublicSiteUrl() } = {}) {
  return clampReply(
    [
      'SELIDIKI Bot — Cek Sebelum Percaya',
      '',
      'Kirim salah satu format berikut untuk pengecekan cepat:',
      '1. Nomor HP/WA (contoh: 081234567890)',
      '2. Bank + Rekening / E-Wallet (contoh: BCA 1234567890 atau DANA 08123456789)',
      '3. Forward atau tempel teks chat mencurigakan untuk dipindai otomatis',
      '',
      `Cek di web: ${siteUrl}/check`,
      `Kenali modus: ${siteUrl}/modus`,
      '',
      DISCLAIMER,
    ].join('\n')
  );
}

function formatUnsupportedMediaReply({ siteUrl = resolvePublicSiteUrl() } = {}) {
  return clampReply(
    [
      'SELIDIKI Bot saat ini hanya memproses pesan teks (voice note, gambar, dan screenshot tidak dikirim ke AI pihak ketiga demi privasi UU PDP).',
      'Silakan forward atau salin teks chat, kirim tautan, nomor HP/WA (contoh: 081234567890), atau Bank + nomor rekening (contoh: BCA 1234567890).',
      '',
      'Ingin cek lewat suara langsung di browser (id-ID)? Buka Web PWA SELIDIKI:',
      `${siteUrl}/check`,
      'Pesan ini tidak mengurangi kuota Anda.',
    ].join('\n')
  );
}

function formatQuotaBlockedReply({
  channel,
  limit,
  used,
  billingPeriod,
  windowType = 'monthly',
  siteUrl = resolvePublicSiteUrl(),
}) {
  const channelLabel = String(channel).toUpperCase() === 'WHATSAPP' ? 'WhatsApp' : 'Telegram';
  const periodPhrase =
    windowType === 'daily'
      ? `harian (${billingPeriod})`
      : `bulan ini (${billingPeriod})`;
  return clampReply(
    [
      `Kuota gratis SELIDIKI Bot ${channelLabel} ${periodPhrase} telah tercapai (${used}/${limit}).`,
      '',
      `Anda tetap dapat memeriksa nomor, rekening, dan chat secara gratis melalui web SELIDIKI:`,
      `${siteUrl}/check`,
      '',
      `Butuh integrasi API untuk UMKM atau bisnis? Lihat paket pilot B2B:`,
      `${siteUrl}/developers`,
      '',
      DISCLAIMER,
    ].join('\n')
  );
}

function formatEntityReply({
  checkResult,
  channel,
  quotaInfo = null,
  siteUrl = resolvePublicSiteUrl(),
}) {
  const { entity, risk, velocity, confidence, disputeStatus } = checkResult;
  const lines = [
    'SELIDIKI — Hasil Cek Entitas',
    `Entitas: ${entity.maskedDisplay}`,
  ];

  if (entity.nameValidated === true && entity.accountHolderName) {
    lines.push(`Nama Rekening: ${entity.accountHolderName} (Tervalidasi)`);
  }

  lines.push(`Skor Risiko: ${risk.score}/100 | Status: ${risk.label}`);
  if (entity.source === 'social_public_x' && risk.score > 0) {
    lines.push('Sumber: Pernah disebut di beberapa laporan publik media sosial (belum terverifikasi resmi).');
  } else if (risk.label === 'BELUM_ADA_LAPORAN') {
    lines.push('Belum ada laporan tercatat — tetap waspada.');
  }
  lines.push(
    `Rincian: Laporan +${risk.breakdown.reports}, Lonjakan +${risk.breakdown.velocity}`
  );
  lines.push(
    `Aktivitas: ${velocity.reportsLast24h} lap/24j (${VELOCITY_LABELS[velocity.level] || velocity.level}) | Keyakinan: ${CONFIDENCE_LABELS[confidence.level] || confidence.level} (${confidence.factors.uniqueReporters} pelapor unik)`
  );

  if (disputeStatus && DISPUTE_LABELS[disputeStatus]) {
    lines.push(`Status Sanggahan: ${DISPUTE_LABELS[disputeStatus]}`);
  }

  const quotaLine = formatQuotaLine(channel, quotaInfo);
  if (quotaLine) lines.push(quotaLine);

  lines.push('');
  lines.push(formatFooterLinks(siteUrl));

  return clampReply(lines.join('\n'));
}

function formatChatAnalysisReply({
  analysis,
  entityChecks = [],
  channel,
  quotaInfo = null,
  siteUrl = resolvePublicSiteUrl(),
}) {
  let combinedScore = Number(analysis?.risk?.score || 0);
  for (const item of entityChecks) {
    const score = Number(item?.risk?.score || 0);
    if (score > combinedScore) combinedScore = score;
  }
  const combinedLabel = scoreToRiskLabel(combinedScore);

  const lines = [
    'SELIDIKI — Hasil Pindai Pesan',
    `Skor Risiko: ${combinedScore}/100 | Status: ${combinedLabel}`,
  ];

  const signals = Array.isArray(analysis?.signals) ? analysis.signals : [];
  if (signals.length > 0) {
    lines.push('Pola terdeteksi:');
    for (const sig of signals.slice(0, 3)) {
      const label = SIGNAL_LABELS[sig.code] || sig.explanation || sig.code;
      lines.push(`- ${label} (+${sig.weight})`);
    }
  } else {
    lines.push('Pola teks: Tidak ditemukan pemicu risiko utama pada isi pesan.');
  }

  if (entityChecks.length > 0) {
    lines.push('Entitas dalam pesan:');
    for (const item of entityChecks.slice(0, 2)) {
      const namePart =
        item.entity.nameValidated === true && item.entity.accountHolderName
          ? ` | a.n. ${item.entity.accountHolderName}`
          : '';
      const disputePart =
        item.disputeStatus && DISPUTE_LABELS[item.disputeStatus]
          ? ` | ${DISPUTE_LABELS[item.disputeStatus]}`
          : '';
      lines.push(
        `- ${item.entity.maskedDisplay}: ${item.risk.score}/100 (${item.risk.label})${namePart}${disputePart}`
      );
    }
  }

  const quotaLine = formatQuotaLine(channel, quotaInfo);
  if (quotaLine) lines.push(quotaLine);

  lines.push('');
  lines.push(formatFooterLinks(siteUrl));

  return clampReply(lines.join('\n'));
}

module.exports = {
  MAX_REPLY_LENGTH,
  resolvePublicSiteUrl,
  formatHelpReply,
  formatUnsupportedMediaReply,
  formatQuotaBlockedReply,
  formatEntityReply,
  formatChatAnalysisReply,
};
