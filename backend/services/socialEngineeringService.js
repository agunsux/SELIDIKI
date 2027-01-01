// services/socialEngineeringService.js
/**
 * SocialEngineeringService — Pure Indonesian Social Engineering Tactic Explainer
 *
 * Detects and explains 6 common Indonesian social engineering tactics in plain language,
 * produces concrete "Saran Langkah Berikutnya", and provides official escalation links
 * (IASC OJK & CekRekening.id) when risk score is medium or high.
 *
 * Strict DI: pure utility service with zero DB, repository, or network imports.
 */

const OFFICIAL_ESCALATION_LINKS = Object.freeze([
  {
    id: 'iasc_ojk',
    label: 'IASC OJK (Indonesia Anti-Scam Centre)',
    url: 'https://iasc.ojk.go.id',
    description: 'Laporkan insiden penipuan transaksi keuangan ke pusat pelaporan resmi OJK & Satgas PASTI.',
  },
  {
    id: 'cekrekening_komdigi',
    label: 'CekRekening.id (Komdigi)',
    url: 'https://cekrekening.id',
    description: 'Periksa atau laporkan rekening bank/e-wallet terindikasi tindak pidana melalui portal resmi pemerintah.',
  },
]);

const TACTIC_DEFINITIONS = Object.freeze([
  {
    code: 'FAKE_URGENCY',
    label: 'Urgensi / Kepanikan Palsu',
    signalCodes: ['URGENCY_IMPERSONATION'],
    patterns: [
      /\b(segera|darurat|mendesak|cepat|sekarang\s+juga|batas\s+waktu|dalam\s+\d+\s*(menit|jam)|1x24\s*jam|hangus)\b/i,
      /\b(rekening|akun|kartu|whatsapp|wa)\s+(anda\s+)?(akan\s+)?(diblokir|ditutup|dibekukan|disuspend|nonaktif)\b/i,
      /\b(perubahan|kenaikan)\s+tarif\s+(transaksi|transfer|bulanan)\b/i,
    ],
    explanation:
      'Pengirim menciptakan rasa panik atau batas waktu sempit agar Anda bertindak tergesa-gesa tanpa sempat memeriksa kebenaran informasi.',
  },
  {
    code: 'CREDENTIAL_REQUEST',
    label: 'Permintaan Kredensial Sensitif',
    signalCodes: ['OTP_PIN_REQUEST', 'CORPORATE_BANKING_OTP_PHISHING'],
    patterns: [
      /\bkode\s*otp\b/i,
      /\botp\b/i,
      /\bpin\s*(atm|mbanking|m-banking|brimo|livin|bca|dana|ovo|gopay|shopeepay|aplikasi)?\b/i,
      /\b(cvv|cvc)\b/i,
      /\b(kode\s+)?(verifikasi|rahasia|password|kata\s+sandi)\s*(wa|whatsapp|akun|bank|login)?\b/i,
      /\b(call\s*forwarding|alihkan\s+panggilan|\*\*21\*|\*21\*|##002#)\b/i,
      /\b(keybca\s*bisnis|token\s*bisnis|corporate\s*banking|appli\s*[12]|respon\s*token)\b/i,
    ],
    explanation:
      'Ada permintaan OTP, PIN, CVV, kode verifikasi WhatsApp, token corporate banking, atau pengalihan panggilan. Bank, dompet digital, dan instansi resmi tidak pernah meminta data rahasia tersebut.',
  },
  {
    code: 'AUTHORITY_IMPERSONATION',
    label: 'Pencatutan Otoritas / Kloning Merek',
    signalCodes: ['BRAND_IMPERSONATION', 'PHISHING_LINK', 'THREAT_INTEL_URL_MATCH', 'FAKE_OJK_PROCESSING_CLAIM'],
    patterns: [
      /\b(cs\s+resmi|pihak\s+bank|petugas\s+ojk|satgas|polisi|polda|djp|pajak|bea\s*cukai|kurir|ekspedisi|admin\s+resmi|kementerian|komdigi|kominfo)\b/i,
      /\b(surat\s+panggilan|tunggakan\s+pajak|paket\s+tertahan|pembekuan\s+rekening)\b/i,
      /\bizin\s+ojk\s+(?:sedang|dalam)\s+(?:di)?proses\b/i,
    ],
    explanation:
      'Pesan mencatut nama institusi resmi (bank, OJK, polisi, pajak, atau kurir) atau mengklaim izin OJK sedang diproses untuk membangun rasa percaya palsu.',
  },
  {
    code: 'MALICIOUS_ATTACHMENT',
    label: 'Lampiran / Instalasi Berbahaya',
    signalCodes: ['APK_MALWARE_LURE'],
    patterns: [
      /\.apk\b/i,
      /\bfile\s+apk\b/i,
      /\b(install|instal|pasang|unduh|download)\s+(aplikasi|apk|file)\b/i,
      /\bundangan\s+(nikah|pernikahan|digital)\b/i,
      /\b(lihat|cek)\s+(foto\s+)?(paket|resi)\b/i,
      /\bsurat\s+tilang\b/i,
      /\be-?tilang\b/i,
    ],
    explanation:
      'Pesan mengarah pada pemasangan file .APK berbahaya yang sering disamarkan sebagai undangan nikah, resi paket, atau surat tilang untuk menyadap SMS dan OTP.',
  },
  {
    code: 'TOO_GOOD_TO_BE_TRUE',
    label: 'Iming-iming Komisi / Tugas Berbayar / Investasi Instan',
    signalCodes: [
      'FAKE_PRIZE',
      'PAID_TASK_COMMISSION_SCAM',
      'TASK_DRAMA_WALK_TO_EARN',
      'FAKE_IPO_SHARE_ALLOCATION',
      'FAKE_COOP_SHARIA_FIXED_RETURN',
    ],
    patterns: [
      /\b(tugas\s+(berbayar|harian|online|like|subscribe|follow)|misi\s+(top\s*-?up|deposit|komisi))\b/i,
      /\b(like\s*(?:&|dan|\/)\s*subscribe|komisi\s+(harian|instan|cair|besar)|gaji\s+harian)\b/i,
      /\b(profit|untung|cuan)\s+(pasti|dijamin|tetap|instan|\d+%)\b/i,
      /\b(investasi\s+titip\s+dana|robot\s+trading|gandakan\s+uang)\b/i,
      /\b(selamat\s+(anda\s+)?(menang|terpilih|mendapatkan)|pemenang\s+(undian|hadiah|giveaway)|klaim\s+hadiah|dana\s+kaget)\b/i,
      /\b(drama\s+china|dracin|walk[\s\-]*to[\s\-]*earn|tebak\s+gambar|alokasi\s+saham|ipo\s+eksklusif)\b/i,
    ],
    explanation:
      'Menjanjikan hadiah, komisi mudah (like/subscribe/dracin/walk-to-earn), alokasi IPO fiktif, atau keuntungan pasti (mis. 20%–35%/10–15 hari). Pola ini umum berujung pada deposit bertahap yang sulit ditarik kembali.',
  },
  {
    code: 'NON_ESCROW_REDIRECT',
    label: 'Pengalihan Transfer Non-Rekber / Segitiga',
    signalCodes: ['NON_ESCROW_DP_PRESSURE_COD_REFUSAL'],
    patterns: [
      /\b(wajib|harus)\s+dp\b/i,
      /\bdp\s+(dulu|duluan|minimal|sekarang|\d+%)\b/i,
      /\b(tidak\s+bisa|tolak|no|anti|tanpa)\s+(cod|rekber|escrow|aplikasi)\b/i,
      /\b(transfer|tf)\s+(langsung|cepat|sekarang)\b/i,
      /\b(rekening\s+(berbeda|lain|sementara|pribadi|keluarga|bendahara)|pindah\s+ke\s+wa|transaksi\s+di\s+luar\s+(aplikasi|tokopedia|shopee|bukalapak))\b/i,
    ],
    explanation:
      'Ada desakan untuk mentransfer cepat di luar platform/rekening bersama (escrow) atau ke rekening berbeda. Jika terjadi masalah, dana sangat sulit dilindungi atau dikembalikan.',
  },
]);

function buildNextSteps(tactics, riskScore) {
  const codes = new Set(tactics.map((t) => t.code));
  const steps = [];

  if (codes.has('MALICIOUS_ATTACHMENT')) {
    steps.push('Jangan unduh atau pasang file .APK. Jika telanjur terpasang, segera putuskan internet, hapus aplikasi, dan ganti PIN/password perbankan dari perangkat lain.');
  }
  if (codes.has('CREDENTIAL_REQUEST')) {
    steps.push('Jangan pernah membagikan OTP, PIN, CVV, atau mengaktifkan pengalihan panggilan. Hubungi call center resmi bank melalui nomor di situs resmi atau belakang kartu.');
  }
  if (codes.has('NON_ESCROW_REDIRECT') || codes.has('TOO_GOOD_TO_BE_TRUE')) {
    steps.push('Tunda transfer atau deposit tambahan. Gunakan metode pembayaran dengan perlindungan (rekber/escrow resmi) dan verifikasi identitas penjual secara mandiri.');
  }
  if (steps.length < 2 && (codes.has('AUTHORITY_IMPERSONATION') || codes.has('FAKE_URGENCY'))) {
    steps.push('Hentikan komunikasi sementara dan verifikasi langsung melalui kanal resmi yang Anda cari sendiri (mis. Kontak OJK 157 atau situs resmi bank).');
  }

  if (steps.length === 0) {
    if (riskScore >= 40) {
      steps.push('Tunda transaksi dan verifikasi ulang identitas pihak terkait lewat kanal resmi yang Anda cari sendiri.');
    } else {
      steps.push('Tetap waspada dan lakukan verifikasi mandiri sebelum mengirim uang atau data pribadi.');
    }
  }

  if (riskScore >= 40 && steps.length < 3) {
    steps.push('Jika dana telanjur terkirim, segera laporkan ke bank terkait, IASC OJK (iasc.ojk.go.id), dan CekRekening.id (cekrekening.id) dengan bukti transaksi.');
  }

  return steps.slice(0, 3);
}

class SocialEngineeringService {
  /**
   * Detect social engineering tactics from text and existing signal codes.
   * @param {{ text?: string, signals?: Array<{ code?: string }>, riskScore?: number }} params
   * @returns {{ tactics: Array<{ code: string, label: string, explanation: string }>, nextSteps: string[], officialEscalationLinks: Array<{ id: string, label: string, url: string, description: string }> }}
   */
  static analyze({ text = '', signals = [], riskScore = 0 } = {}) {
    const rawText = typeof text === 'string' ? text : '';
    const signalCodeSet = new Set(
      Array.isArray(signals) ? signals.map((s) => String(s?.code || '').trim()).filter(Boolean) : []
    );

    const tactics = [];
    for (const def of TACTIC_DEFINITIONS) {
      const matchedBySignal = def.signalCodes.some((c) => signalCodeSet.has(c));
      const matchedByPattern = rawText ? def.patterns.some((rx) => rx.test(rawText)) : false;
      if (matchedBySignal || matchedByPattern) {
        tactics.push({
          code: def.code,
          label: def.label,
          explanation: def.explanation,
        });
      }
    }

    const numericScore = Number.isFinite(Number(riskScore)) ? Number(riskScore) : 0;
    const nextSteps = buildNextSteps(tactics, numericScore);
    const officialEscalationLinks =
      numericScore >= 40 ? OFFICIAL_ESCALATION_LINKS.map((item) => ({ ...item })) : [];

    return {
      tactics,
      nextSteps,
      officialEscalationLinks,
    };
  }
}

SocialEngineeringService.TACTIC_DEFINITIONS = TACTIC_DEFINITIONS;
SocialEngineeringService.OFFICIAL_ESCALATION_LINKS = OFFICIAL_ESCALATION_LINKS;

module.exports = SocialEngineeringService;
