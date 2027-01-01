const Search = require('./universalSearchService');
const Report = require('./reportService');
const Normalizer = require('../utils/entityNormalizer');
const { supportFooter } = require('../utils/supportConfig');

const site = 'https://selidiki.id';
const footer = `Bot otomatis SELIDIKI • Cek gratis: ${site}/check • Sanggah/Privasi: ${site}/sanggah`;
const dispute = `Sanggahan: ${site}/sanggah`;
// Kept intentionally at 4 compact lines (one-reply Meta 2026 funnel + backward compatible).
const help = [
  '*Bot Otomatis SELIDIKI* (cek indikasi penipuan)',
  '1. Forward chat/link mencurigakan atau kirim no. HP / rekening.',
  '2. Ketik LAPOR <nomor/rekening/link> <modus>. Jangan kirim NIK/KTP/kartu.',
  `Cek aman: ${site}/check • Sanggahan/Bantuan: ${site}/sanggah • Privasi: ${site}/privacy`,
].join('\n');

const SENSITIVE_KEYWORD_REGEX =
  /\b(?:no\.?\s*ktp|nomor\s*ktp|foto\s*ktp|nik\s*ktp|nik\s*:?\s*\d{6,}|kartu\s*(?:kredit|debit|atm)|nomor\s*kartu|cvv|cvc|expiry|masa\s*berlaku\s*kartu)\b/i;
const NIK_16_REGEX = /(?<!\d)[1-9]\d{15}(?!\d)/;
const CARD_DIGITS_REGEX = /(?<!\d)(?:\d{4}[\s\-]?){3}\d{1,7}(?!\d)/;

const SCAM_DOMAIN_KEEP_REGEX =
  /\b(?:cek|lapor|laporkan|scam|tipu|penipu\w*|phish\w*|otp|pin|apk|transfer|tf|dp|cod|rekber|escrow|rekening|bank|bca|bri|bni|mandiri|bsi|dana|ovo|gopay|shopeepay|linkaja|ojk|pinjol|pindar|invest\w*|trading|kripto|crypto|hadiah|undian|komisi|tugas|kurir|resi|tilang|blokir|tarif|pajak|koperasi|syariah|ipo|saham|qris|pasti|bappebti|sanggah|modal|bantuan|menu|halo|hai|hi|start|help)\b/i;
const OFF_TOPIC_REGEX =
  /\b(?:buat(?:kan)?\s+(?:esai|essay|puisi|cerita|dongeng|kode|code|script|program|pantun|surat\s+lamaran|artikel|makalah)|tulis(?:kan)?\s+(?:kode|code|script|python|javascript|esai|puisi|cerita)|resep\s+(?:masak\w*|makanan|kue|minuman)|siapa\s+(?:presiden|penemu|pencipta|juara)|terjemah(?:kan)?\s+ke|translate\s+to|hitung(?:kan)?\s+(?:integral|turunan|matriks|persamaan)|cuaca\s+(?:hari\s+ini|besok|di)|jadwal\s+(?:pertandingan|bola|film)|ceritakan\s+(?:lelucon|joke|dongeng)|rekomendasi\s+(?:film|anime|lagu|wisata|makan))\b/i;

function isSafeNonPhoneCardCandidate(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  if (digits.startsWith('08') || digits.startsWith('628')) return false;
  return true;
}

function detectSensitivePersonalData(text) {
  const input = String(text || '');
  if (!input.trim()) return false;
  if (SENSITIVE_KEYWORD_REGEX.test(input)) return true;
  const nikMatch = input.match(NIK_16_REGEX);
  if (nikMatch && !nikMatch[0].startsWith('628')) return true;
  const cardMatches = input.match(new RegExp(CARD_DIGITS_REGEX.source, 'g')) || [];
  if (cardMatches.some(isSafeNonPhoneCardCandidate)) return true;
  return false;
}

function isOffTopicMeta47(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed || /^lapor\s+/i.test(trimmed)) return false;
  if (/https?:\/\/|hxxps?:\/\/|\.apk\b|(?<!\d)(?:\+62|62|0)8\d{7,12}(?!\d)/i.test(trimmed)) return false;
  if (SCAM_DOMAIN_KEEP_REGEX.test(trimmed)) return false;
  return OFF_TOPIC_REGEX.test(trimmed);
}

function sensitiveDataReply() {
  return [
    '⚠️ *Jangan kirim NIK/KTP, foto kartu, CVV, atau nomor kartu penuh di WhatsApp.*',
    'Demi keamanan & privasi UU PDP, Bot Otomatis SELIDIKI tidak menyimpan data sensitif tersebut.',
    `Gunakan halaman aman untuk cek rekening/pra-transfer: ${site}/check`,
    `Bantuan/sanggahan: ${site}/sanggah • Privasi: ${site}/privacy`,
  ].join('\n');
}

function offTopicReply() {
  return [
    `Bot Otomatis SELIDIKI khusus membantu cek indikasi penipuan (link, nomor HP/WA, rekening, atau chat mencurigakan), bukan asisten AI umum.`,
    `Silakan kirim objek yang ingin dicek atau buka: ${site}/check • Bantuan/sanggahan: ${site}/sanggah`,
  ].join('\n');
}

function withSoftCapFooter(replyText, { softCapReached = false, telegramUsername = '' } = {}) {
  const base = String(replyText || '').trim();
  if (!softCapReached) return base;
  const cleanTg = String(telegramUsername || '').replace(/^@/, '').trim();
  const tgHint = /^[a-zA-Z0-9_]{5,32}$/.test(cleanTg)
    ? ` atau Telegram Rp 0: https://t.me/${cleanTg}`
    : '';
  return `${base}\nKuota gratis WA bulan ini hampir penuh — lanjut cek tanpa batas di ${site}/check${tgHint}`;
}

function mediaReply(type, apk) {
  if (apk) return ['🔴 *RISIKO TINGGI*', 'File .APK lewat WhatsApp sering dipakai untuk membajak HP dan m-banking. Jangan diinstal!', dispute, footer, ...supportFooter('HIGH')].join('\n');
  if (type === 'audio' || type === 'voice') return `Bot otomatis ini hanya memproses pesan teks; untuk cek suara, buka ${site}/check dan tekan tombol mikrofon. Anda juga bisa mengetik atau forward teks, nomor, atau link di chat ini. Privasi: ${site}/privacy`;
  if (type === 'image') return `Jangan kirim foto KTP/kartu di WA. Ketik nomor HP, rekening, atau link di gambar, atau cek aman di ${site}/check (balasan ini tidak mengurangi kuota). Sanggahan: ${site}/sanggah`;
  return `Bot otomatis ini belum memeriksa lampiran. Silakan ketik atau forward teks, nomor, atau link di sini: ${site}/check • Privasi: ${site}/privacy`;
}

async function lookup(query, actorId) {
  const result = await Search.search({ query, actorId, localOnly: true });
  const { score, label, breakdown } = result.risk;
  const risky = score > 0 || result.signals.length > 0;
  const sources = [...new Set([
    ...result.matches.map((match) => match.sourceLabel),
    ...(result.signals.length ? ['Pola Modus Lokal'] : []),
    ...(result.extractedEntities.some((entity) => entity.knownRiskScore > 0) ? ['Laporan Komunitas'] : []),
    ...(!result.matches.length && !result.signals.length ? result.sourceAttribution.map((source) => source.label) : []),
  ])].slice(0, 3);
  const isSocialPublic = result.entity?.source === 'social_public_x';
  const reasons = [
    ...new Set(result.matches.map((match) => `Cocok dengan indikator terindeks: ${match.sourceLabel}.`)),
    ...result.signals.filter((signal) => signal.code !== 'THREAT_INTEL_URL_MATCH').map((signal) => signal.explanation),
    ...(isSocialPublic
      ? ['Pernah disebut di beberapa laporan publik media sosial (belum terverifikasi resmi).']
      : breakdown.reports > 0 && !result.matches.length
        ? ['Ada catatan risiko dari laporan yang telah ditinjau.']
        : []),
    ...(breakdown.velocity > 0 ? ['Ada lonjakan laporan terbaru.'] : []),
  ].slice(0, 3);
  return [
    label === 'RISIKO_TINGGI' ? '🔴 *RISIKO TINGGI*' : risky ? '🟡 *PERLU WASPADA*' : '⚪ *BELUM ADA LAPORAN TERCATAT*',
    `Skor: ${score}/100 • Sumber: ${sources.join(', ') || 'Indeks SELIDIKI'}`,
    ...reasons.map((reason) => `• ${reason}`),
    risky ? 'Jangan transfer, klik tautan, atau berikan OTP. Cek lewat kanal resmi.' : 'Belum ada laporan tercatat — tetap waspada. Cek lewat kanal resmi.',
    ...(risky ? [dispute] : []),
    footer,
    ...supportFooter(result.risk.level || label),
  ].join('\n');
}

async function report(text, senderHash) {
  const match = text.match(/^lapor\s+(\S+)(?:\s+(\S+))?(?:\s+([\s\S]+))?$/i);
  const usage = `Format: LAPOR <nomor/rekening/link> <modus singkat> (contoh: LAPOR BCA 1234567890 transfer palsu). Jangan sertakan NIK/KTP/OTP. Bantuan: ${site}/sanggah`;
  if (!match?.[2]) return usage;
  const [, target, second, rest] = match;
  let entity;
  let modus = [second, rest].filter(Boolean).join(' ');
  try {
    if (/^(?:https?:\/\/|hxxps?:\/\/|[a-z0-9-]+\.[a-z])/i.test(target)) entity = Normalizer.normalizeUrlOrDomain(target);
    else if (rest && /^[a-z][a-z-]*$/i.test(target) && /^\d[\d.-]*$/.test(second)) {
      entity = Normalizer.normalizeBankAccount(second, target);
      modus = rest;
    } else if (target.includes(':')) entity = Normalizer.normalizeBankAccount(target);
    else entity = Normalizer.normalizePhone(target);
  } catch {
    return usage;
  }
  const category = /\.apk\b/i.test(modus) ? 'apk_malware' : /\b(?:otp|pin)\b/i.test(modus) ? 'social_engineering'
    : /phishing|tautan palsu/i.test(modus) ? 'phishing' : 'other';
  try {
    await Report.submitReport({
      type: entity.type, value: entity.accountNumber || entity.canonical, bankCode: entity.bankCode,
      category, reporterId: senderHash, hashOnly: true, evidenceMetadata: { source: 'wa_bot_report' },
    });
  } catch (error) {
    if (error.code === 'DUPLICATE_REPORT') return `Terima kasih. Laporan Anda untuk entitas ini sudah tercatat. • Bot otomatis SELIDIKI • ${site}/sanggah`;
    throw error;
  }
  return `Terima kasih, laporan diterima untuk ditinjau. Laporan baru tidak langsung mengubah skor risiko. • ${site}/sanggah`;
}

module.exports = {
  help,
  mediaReply,
  lookup,
  report,
  detectSensitivePersonalData,
  isOffTopicMeta47,
  sensitiveDataReply,
  offTopicReply,
  withSoftCapFooter,
};
