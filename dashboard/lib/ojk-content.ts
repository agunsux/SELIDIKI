import type { OjkEntityItem } from '@/lib/ojk-api';

export type RelatedGuideLink = {
  href: string;
  label: string;
  kind: 'Modus' | 'Artikel' | 'Direktori';
};

export type OjkCategoryGuide = {
  key: 'pinjol_ilegal' | 'investasi_ilegal' | 'gadai_ilegal' | 'pbk_ilegal';
  riskHeading: string;
  riskSummaryLead: (entity: OjkEntityItem) => string;
  modusPatterns: string[];
  legalComparison: string;
  emergencyHeading: string;
  emergencySteps: string[];
  reportingChannels: string;
  relatedModus: RelatedGuideLink[];
  relatedArticles: RelatedGuideLink[];
  crossDirectoryLink: RelatedGuideLink;
};

const GUIDES: Record<OjkCategoryGuide['key'], OjkCategoryGuide> = {
  pinjol_ilegal: {
    key: 'pinjol_ilegal',
    riskHeading: 'Analisis Risiko & Pola Modus Pinjol Ilegal',
    riskSummaryLead: (entity) =>
      `Entitas ${entity.name} masuk dalam kategori ${entity.category_label} pada rilis ${entity.authority} (${entity.release_period}). Layanan pinjaman daring tanpa izin OJK berisiko melanggar batas suku bunga, menerapkan denda tidak wajar, serta menyalahgunakan akses data pribadi perangkat.`,
    modusPatterns: [
      'Penyebaran penawaran pinjaman melalui SMS, WhatsApp pribadi, atau tautan file .APK di luar toko aplikasi resmi (Play Store/App Store).',
      'Permintaan izin akses perangkat melampaui batas OJK — termasuk Kontak, SMS, Log Panggilan, dan Galeri — untuk mengintimidasi peminjam.',
      'Potongan biaya admin awal yang besar, tenor pengembalian sangat singkat (sering 7–14 hari), serta pencatutan nama platform Pindar legal agar tampak meyakinkan.',
    ],
    legalComparison:
      'Penyelenggara Pindar (LPBBTI) berizin OJK tidak memasarkan pinjaman lewat SMS/WA pribadi, wajib membatasi akses perangkat pada Kamera, Mikrofon, dan Lokasi (CAMILAN), serta tercantum di direktori resmi OJK.',
    emergencyHeading: 'Checklist Langkah Darurat Jika Terlanjur Menginstal atau Diteror DC Ilegal',
    emergencySteps: [
      'Segera hentikan pemasangan atau hapus aplikasi tidak resmi, lalu cabut izin akses Kontak, SMS, Penyimpanan, dan Telepon pada pengaturan ponsel.',
      'Jangan membagikan kode OTP, PIN m-banking, atau mentransfer biaya admin/perpanjangan ke rekening perorangan yang tidak jelas.',
      'Simpan seluruh bukti percakapan, tangkapan layar ancaman, nomor WhatsApp penagih, serta nomor rekening tujuan tanpa menghapus riwayat.',
      'Beri tahu keluarga dan kontak darurat agar mengabaikan pesan intimidasi atau pencemaran nama baik dari nomor penagih.',
      'Laporkan entitas dan bukti teror ke Satgas PASTI OJK (satgaspasti@ojk.go.id / Kontak OJK 157 / WA 081-157-157-157), Indonesia Anti-Scam Centre (iasc.ojk.go.id), dan Patroli Siber Polri.',
    ],
    reportingChannels:
      'Kontak OJK 157 · WhatsApp resmi OJK 081-157-157-157 · satgaspasti@ojk.go.id · iasc.ojk.go.id',
    relatedModus: [
      { href: '/modus/pinjol-ilegal-teror-dc', label: 'Panduan Pinjol Ilegal & Teror DC', kind: 'Modus' },
      { href: '/modus/file-apk-undangan-kurir-tilang', label: 'Waspada File .APK Berbahaya di WhatsApp', kind: 'Modus' },
    ],
    relatedArticles: [
      { href: '/blog/cara-bedakan-pinjol-legal-ojk-vs-pinjol-ilegal', label: 'Cara Bedakan Pinjol Legal OJK vs Pinjol Ilegal', kind: 'Artikel' },
      { href: '/blog/awas-file-apk-palsu-whatsapp-undangan-nikah-resi-tilang', label: 'Awas File .APK Palsu di WhatsApp', kind: 'Artikel' },
    ],
    crossDirectoryLink: {
      href: '/pinjol-legal',
      label: 'Cek Daftar Pindar Berizin OJK',
      kind: 'Direktori',
    },
  },
  investasi_ilegal: {
    key: 'investasi_ilegal',
    riskHeading: 'Analisis Risiko & Pola Modus Investasi Ilegal',
    riskSummaryLead: (entity) =>
      `Entitas ${entity.name} tercatat dalam kategori ${entity.category_label} pada rilis ${entity.authority} (${entity.release_period}). Penawaran investasi atau penghimpunan dana tanpa izin berpotensi menerapkan skema Ponzi, impersonasi merek resmi, atau penguncian dana sepihak.`,
    modusPatterns: [
      'Janji imbal hasil tetap harian atau mingguan tanpa risiko (misalnya profit 5%–30% per hari) yang tidak realistis dibanding instrumen keuangan berizin.',
      'Penggalangan anggota melalui grup Telegram atau WhatsApp VIP dengan tangkapan layar testimoni pencairan rekayasa.',
      'Syarat tambahan berupa biaya pajak, biaya aktivasi akun, atau deposit berjenjang setiap kali korban mencoba menarik saldo (withdraw).',
    ],
    legalComparison:
      'Produk investasi legal di Indonesia selalu mencantumkan risiko kerugian pasar, diawasi oleh OJK atau Bappebti sesuai instrumennya, dan tidak menggunakan rekening pribadi untuk menampung dana nasabah.',
    emergencyHeading: 'Checklist Langkah Darurat Jika Sudah Menyetor Dana ke Investasi Ilegal',
    emergencySteps: [
      'Hentikan seluruh setoran tambahan seketika — permintaan transfer biaya pajak, unlock, atau verifikasi saldo merupakan ciri khas skema penipuan.',
      'Kumpulkan bukti lengkap: mutasi bank/e-wallet, nama dan nomor rekening penerima, tangkapan layar grup Telegram/WA, serta tautan atau domain situs.',
      'Segera hubungi call center resmi bank pengirim atau penyedia e-wallet untuk melaporkan transaksi mencurigakan dan meminta penelusuran/pemblokiran rekening tujuan.',
      'Ajukan laporan ke Indonesia Anti-Scam Centre (iasc.ojk.go.id), Satgas PASTI OJK (satgaspasti@ojk.go.id / 157), dan kepolisian setempat.',
      'Jika sempat menghubungkan dompet kripto ke situs terkait, segera cabut izin akses token (revoke approval) dan pindahkan aset tersisa ke dompet baru.',
    ],
    reportingChannels:
      'Indonesia Anti-Scam Centre (iasc.ojk.go.id) · Kontak OJK 157 · satgaspasti@ojk.go.id · Call Center Bank Pengirim',
    relatedModus: [
      { href: '/modus/investasi-bodong-trading-crypto-scam', label: 'Modus Investasi Bodong & Crypto Scam', kind: 'Modus' },
      { href: '/modus/lowongan-kerja-paruh-waktu-like-subscribe', label: 'Modus Tugas Top-Up Berjenjang', kind: 'Modus' },
    ],
    relatedArticles: [
      { href: '/blog/ciri-investasi-bodong-dan-trading-palsu-indonesia', label: '6 Red Flag Investasi Bodong & Trading Palsu', kind: 'Artikel' },
      { href: '/blog/modus-kerja-paruh-waktu-like-subscribe-telegram', label: 'Modus Kerja Paruh Waktu & Tugas Top-Up Telegram', kind: 'Artikel' },
    ],
    crossDirectoryLink: {
      href: '/radar',
      label: 'Pantau Radar Modus Indonesia',
      kind: 'Direktori',
    },
  },
  gadai_ilegal: {
    key: 'gadai_ilegal',
    riskHeading: 'Analisis Risiko & Pola Modus Pergadaian Ilegal',
    riskSummaryLead: (entity) =>
      `Entitas ${entity.name} termasuk dalam kategori ${entity.category_label} menurut rilis ${entity.authority} (${entity.release_period}). Usaha pergadaian swasta yang beroperasi tanpa izin resmi melanggar ketentuan UU P2SK dan tidak berada dalam pengawasan perlindungan konsumen OJK.`,
    modusPatterns: [
      'Menawarkan pencairan cepat barang jaminan (BPKB, gawai, perhiasan, elektronik) tanpa surat bukti gadai (SBG) standar dan tanpa rincian biaya transparan.',
      'Ketiadaan penaksir bersertifikat serta tidak adanya jaminan asuransi atas barang berharga yang dititipkan konsumen.',
      'Risiko pelelangan sepihak sebelum jatuh tempo yang jelas, bunga/biaya sewa modal tidak wajar, atau hambatan saat konsumen hendak menebus barang jaminan.',
    ],
    legalComparison:
      'Usaha pergadaian resmi yang berizin OJK wajib mencantumkan nomor izin usaha, menerbitkan Surat Bukti Gadai tertulis yang jelas, mengasuransikan barang jaminan, serta memiliki prosedur lelang dan pelunasan transparan.',
    emergencyHeading: 'Checklist Langkah Darurat Jika Sudah Menggadaikan Barang di Gadai Ilegal',
    emergencySteps: [
      'Amankan seluruh bukti transaksi: foto barang jaminan, kuitansi/nota gadai, riwayat chat kesepakatan bunga, dan bukti transfer pembayaran.',
      'Jangan menyerahkan dokumen identitas asli tambahan (seperti KTP asli ditahan) atau menyetujui perjanjian baru tanpa rincian bunga dan jatuh tempo tertulis.',
      'Catat alamat fisik gerai, akun media sosial, dan nomor telepon pengelola untuk keperluan verifikasi dan pelaporan resmi.',
      'Periksa daftar usaha pergadaian resmi melalui Kontak OJK 157 atau WhatsApp resmi OJK 081-157-157-157 sebelum melakukan pelunasan atau transaksi lanjutan.',
      'Laporkan praktik pergadaian ilegal atau penahanan barang sepihak ke Satgas PASTI OJK (satgaspasti@ojk.go.id) serta kepolisian apabila terdapat unsur pidana.',
    ],
    reportingChannels:
      'Kontak OJK 157 · WhatsApp resmi OJK 081-157-157-157 · satgaspasti@ojk.go.id · Kepolisian setempat',
    relatedModus: [
      { href: '/modus/pinjol-ilegal-teror-dc', label: 'Modus Pinjaman Ilegal & Intimidasi', kind: 'Modus' },
      { href: '/modus/penipuan-segitiga-jual-beli-rekening-mencurigakan', label: 'Waspada Transaksi & Rekening Mencurigakan', kind: 'Modus' },
    ],
    relatedArticles: [
      { href: '/blog/cara-bedakan-pinjol-legal-ojk-vs-pinjol-ilegal', label: 'Cara Cek Legalitas Layanan Pinjaman OJK', kind: 'Artikel' },
      { href: '/blog/ciri-link-phishing-bank-ewallet-promo-ramadan-lebaran', label: 'Ciri-Ciri Link Phishing Bank & E-Wallet', kind: 'Artikel' },
    ],
    crossDirectoryLink: {
      href: '/metodologi',
      label: 'Metodologi Verifikasi Data SELIDIKI',
      kind: 'Direktori',
    },
  },
  pbk_ilegal: {
    key: 'pbk_ilegal',
    riskHeading: 'Analisis Risiko & Pola Modus Perdagangan Berjangka / Trading Ilegal',
    riskSummaryLead: (entity) =>
      `Entitas ${entity.name} diklasifikasikan dalam kategori ${entity.category_label} menurut pengawasan ${entity.authority} (${entity.release_period}). Platform trading berjangka, forex, atau derivatif tanpa izin resmi berisiko memanipulasi harga dan menahan dana nasabah.`,
    modusPatterns: [
      'Menawarkan paket robot trading, copy-trade, atau sinyal pasti untung harian dengan dalih terhubung ke broker luar negeri.',
      'Penyetoran margin atau top-up diarahkan ke rekening perorangan atau dompet kripto yang tidak terpisah (non-segregated account).',
      'Hambatan penarikan keuntungan dengan alasan pajak, margin call rekayasa, atau verifikasi akun berbayar.',
    ],
    legalComparison:
      'Pialang berjangka legal wajib mengantongi izin resmi regulator Indonesia (Bappebti/OJK sesuai sektor), menggunakan rekening terpisah (segregated account), dan mencantumkan peringatan risiko kerugian yang jelas.',
    emergencyHeading: 'Checklist Langkah Darurat Jika Sudah Terlibat Platform Trading Ilegal',
    emergencySteps: [
      'Hentikan seluruh setoran margin tambahan dan jangan mengikuti instruksi top-up penutup kerugian.',
      'Simpan riwayat transaksi platform, tangkapan layar aplikasi/situs, bukti transfer bank, serta identitas mentor atau grup promosi.',
      'Segera laporkan ke Bappebti (pengaduan.bappebti.go.id), Satgas PASTI OJK (satgaspasti@ojk.go.id), dan Indonesia Anti-Scam Centre (iasc.ojk.go.id).',
      'Hubungi bank pengirim untuk melaporkan rekening tujuan mencurigakan dan periksa keamanan kredensial email/m-banking Anda.',
    ],
    reportingChannels:
      'Bappebti (pengaduan.bappebti.go.id) · Indonesia Anti-Scam Centre (iasc.ojk.go.id) · Kontak OJK 157 · satgaspasti@ojk.go.id',
    relatedModus: [
      { href: '/modus/investasi-bodong-trading-crypto-scam', label: 'Modus Investasi Bodong & Trading Palsu', kind: 'Modus' },
      { href: '/modus/phishing-mobile-banking-tarif-transfer', label: 'Waspada Phishing & Pencurian Kredensial', kind: 'Modus' },
    ],
    relatedArticles: [
      { href: '/blog/ciri-investasi-bodong-dan-trading-palsu-indonesia', label: '6 Red Flag Investasi Bodong & Trading Palsu', kind: 'Artikel' },
      { href: '/blog/modus-kerja-paruh-waktu-like-subscribe-telegram', label: 'Modus Kerja Paruh Waktu & Tugas Top-Up Telegram', kind: 'Artikel' },
    ],
    crossDirectoryLink: {
      href: '/metodologi',
      label: 'Metodologi Verifikasi Data SELIDIKI',
      kind: 'Direktori',
    },
  },
};

export function getOjkCategoryGuide(category: string): OjkCategoryGuide {
  if (category === 'investasi_ilegal') return GUIDES.investasi_ilegal;
  if (category === 'gadai_ilegal') return GUIDES.gadai_ilegal;
  if (category === 'pbk_ilegal' || category === 'bappebti_illegal') return GUIDES.pbk_ilegal;
  return GUIDES.pinjol_ilegal;
}

export function buildOjkEntityFaqs(
  entity: OjkEntityItem,
  guide: OjkCategoryGuide
): Array<{ question: string; answer: string }> {
  const aliasNote =
    entity.aliases.length > 0
      ? ` Entitas ini juga dikenal dengan alias atau varian nama: ${entity.aliases.join(', ')}.`
      : '';
  const domainNote =
    entity.domains.length > 0
      ? ` Domain atau tautan terkait yang tercatat: ${entity.domains.join(', ')}.`
      : ' Rilis publik ini tidak mencantumkan domain tetap; tetap waspadai tautan baru, iklan media sosial, atau file .APK yang mencatut nama tersebut.';

  return [
    {
      question: `Apakah ${entity.name} terdaftar dan memiliki izin resmi OJK?`,
      answer: `Tidak. Berdasarkan rilis publik ${entity.authority} (${entity.release_period}), ${entity.name} tercatat dalam kategori ${entity.category_label} dengan status "${entity.status}".${aliasNote}`,
    },
    {
      question: `Apa ciri risiko utama dari ${entity.name} (${entity.category_label})?`,
      answer: `${entity.risk_summary} ${guide.modusPatterns[0]}${domainNote}`,
    },
    {
      question: `Bagaimana cara melapor jika sudah dirugikan atau dihubungi oleh ${entity.name}?`,
      answer: `Hentikan transaksi atau pembayaran baru, simpan tangkapan layar bukti percakapan dan mutasi rekening, lalu laporkan melalui ${guide.reportingChannels}. Anda juga dapat memeriksa nomor HP, rekening, atau tautan terkait secara gratis di SELIDIKI Check.`,
    },
    {
      question: `Apakah data status ${entity.name} di SELIDIKI bisa dikoreksi jika ada pembaruan resmi?`,
      answer: `Ya. SELIDIKI mengikuti rilis resmi ${entity.authority} dan menyediakan halaman Sanggahan (/sanggah) bagi pihak yang ingin mengajukan koreksi atau pembaruan bukti resmi apabila terjadi perubahan status legalitas.`,
    },
  ];
}
