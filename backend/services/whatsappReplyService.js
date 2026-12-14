const Search = require('./universalSearchService');
const Report = require('./reportService');
const Normalizer = require('../utils/entityNormalizer');
const { supportFooter } = require('../utils/supportConfig');

const site = 'https://selidiki.id';
const footer = `Bagikan hasil ini ke keluarga • Cek gratis: ${site}`;
const dispute = `Sanggahan: ${site}/sanggah`;
const help = [
  '*Halo! Ini Bot SELIDIKI.*',
  '1. Forward chat atau link mencurigakan.',
  '2. Kirim nomor HP, rekening (contoh: BCA 1234567890), atau nama pinjol.',
  '3. Ketik LAPOR <nomor/rekening/link> <modus singkat>.',
].join('\n');

function mediaReply(type, apk) {
  if (apk) return ['🔴 *RISIKO TINGGI*', 'File .APK lewat WhatsApp sering dipakai untuk membajak HP dan m-banking. Jangan diinstal!', dispute, footer, ...supportFooter('HIGH')].join('\n');
  if (type === 'audio' || type === 'voice') return `Bot ini hanya memproses pesan teks; untuk cek suara, buka ${site}/check dan tekan tombol mikrofon. Anda juga bisa mengetik atau forward teks, nomor, atau link di chat ini.`;
  if (type === 'image') return `Ketik nomor HP, rekening, atau link di gambar, atau forward teks chat-nya untuk dicek langsung. Balasan ini tidak mengurangi kuota; cek gratis juga di ${site}.`;
  return `Bot ini belum memeriksa lampiran. Silakan ketik atau forward teks, nomor, atau link di sini: ${site}.`;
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
  const usage = 'Format: LAPOR <nomor/rekening/link> <modus singkat> (contoh: LAPOR BCA 1234567890 transfer palsu). Jangan sertakan OTP atau data pribadi lain.';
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
    if (error.code === 'DUPLICATE_REPORT') return 'Terima kasih. Laporan Anda untuk entitas ini sudah tercatat.';
    throw error;
  }
  return 'Terima kasih, laporan diterima untuk ditinjau. Laporan baru tidak langsung mengubah skor risiko.';
}

module.exports = { help, mediaReply, lookup, report };