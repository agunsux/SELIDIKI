import { modusCatalog } from '@/lib/modus-catalog';
import { readOjkDirectory } from '@/lib/ojk-api';
import { readPublicStats } from '@/lib/proxy';
import { getSiteOrigin } from '@/lib/site-url';
import type { PublicStats } from '@/lib/contracts';

export const dynamic = 'force-dynamic';

export async function GET() {
  const origin = getSiteOrigin();
  let stats: PublicStats | null = null;
  try {
    const res = await readPublicStats();
    if (res.ok) stats = (await res.json()) as PublicStats;
  } catch {
    // Graceful fallback if stats unavailable
  }

  const ojk = await readOjkDirectory({ limit: 500 });
  const localTotal = stats?.by_scope?.indonesia_local.total ?? stats?.by_type.illegal_entity ?? ojk?.total ?? 0;
  const globalTotal = stats?.by_scope?.global_threat_intel.total ?? stats?.by_type.url_domain ?? 0;
  const ojkCount = stats?.by_scope?.indonesia_local.ojk_satgas_pasti ?? ojk?.total ?? 0;
  const communityCount = stats?.by_scope?.indonesia_local.community ?? 0;

  const lines = [
    '# SELIDIKI — Pusat Cek Penipuan, Pinjol Ilegal OJK & Link Phishing Indonesia',
    '',
    '> SELIDIKI adalah platform deteksi dini penipuan digital dan verifikasi entitas keuangan di Indonesia. Publik dapat memeriksa nomor HP, rekening bank, tautan phishing/malware .APK, entitas ilegal OJK Satgas PASTI, serta pesan chat mencurigakan secara gratis sesuai kepatuhan UU PDP No. 27/2022.',
    '',
    '## Ringkasan Cakupan Data (Live & Terpisah)',
    `- Data Lokal & Resmi Indonesia: ${localTotal.toLocaleString('en-US')} entitas (${ojkCount.toLocaleString('en-US')} rilis resmi OJK Satgas PASTI + Bappebti/Kemendag + ${communityCount.toLocaleString('en-US')} laporan komunitas terindeks HMAC-SHA256) ditambah 267 whitelist resmi BI/OJK.`,
    `- Indikator Ancaman Global (Commercial-Safe): ${globalTotal.toLocaleString('en-US')} URL/domain ancaman siber dari PhishTank Verified (Cisco Talos) dan CERT.PL Warning List (NASK), dilengkapi Real-Time URL Shield (SSRF-safe unshorten, RDAP domain age, dan adapter opsional Google Web Risk).`,
    '- Prinsip Kepatuhan: Nomor HP dan rekening di-hash dengan keyed HMAC-SHA256, tidak ada unggah kontak pengguna, dan tidak pernah mengklaim indikator siber global sebagai data lokal Indonesia.',
    '',
    '## Rujukan Utama',
    `- [Alat Pemeriksaan Universal, Cek Pra-Transfer & QR/QRIS Inspector](${origin}/check): Cek nomor telepon, rekening bank BI-FAST, kombinasi pra-transfer, pindai QR/QRIS 100% lokal di browser, tautan, file .APK, entitas OJK, atau teks chat dengan penjelasan taktik rekayasa sosial.`,
    `- [Direktori Laporan Scam Terkurasi (Tersamar UU PDP)](${origin}/laporan-terbaru): Daftar filterable laporan terverifikasi moderasi & rilis resmi regulator (Rekening Bank, WhatsApp/HP, Link/Domain, Entitas Ilegal OJK/Bappebti) dengan format tersamar aman UU PDP, pencarian hash HMAC-SHA256, dan tombol Ajukan Sanggahan.`,
    `- [Kanal Gratis Web PWA & Telegram Bot Rp 0]: Seluruh pengecekan tersedia gratis melalui Web PWA (${origin}/check) dan Telegram Bot webhook Rp 0 tanpa kuota 1.000 pesan per bulan.`,
    `- [Verified Seller Pilot Badge](${origin}/verifikasi-penjual): Pendaftaran gratis lencana verifikasi penjual online non-rekber dengan halaman publik /v/[slug], QR Code lokal, dan data tersamar UU PDP.`,
    `- [Direktori Pinjol & Investasi Ilegal OJK Satgas PASTI](${origin}/pinjol-ilegal): Daftar resmi entitas tidak berizin (${ojk?.total ?? 80} entitas terkurasi).`,
    `- [Ensiklopedia Modus Penipuan Indonesia](${origin}/modus): Panduan ${modusCatalog.length} pola modus teratas beserta tanda bahaya & langkah darurat.`,
    `- [Radar Modus Agregat Anonim](${origin}/radar): Statistik agregat tren kategori dan sinyal aturan lokal tanpa PII.`,
    `- [Metodologi Skor & Transparansi Data](${origin}/metodologi): Rincian Risk Accumulation, Velocity Scoring, Community Confidence, hak sanggah, dan UU PDP.`,
    `- [Blog & Panduan Edukasi](${origin}/blog): Artikel panduan praktis anti-penipuan digital.`,
    `- [Formulir Laporan Komunitas](${origin}/lapor): Laporkan indikasi nomor atau rekening mencurigakan.`,
    `- [Formulir Sanggahan & Koreksi](${origin}/sanggah): Mekanisme koreksi data berbasis bukti.`,
    `- [Direktori Pindar Berizin OJK](${origin}/pinjol-legal): Snapshot bertanggal; tidak menjamin status terkini atau keamanan tautan.`,
    `- [Kebijakan Privasi UU PDP](${origin}/privacy): Standar privasi dan penghapusan data.`,
    `- [RSS Feed Edukasi](${origin}/feed.xml): Feed XML artikel terbit.`,
    `- [Referensi Lengkap LLM](${origin}/llms-full.txt): Dokumentasi lengkap beserta daftar modus, sumber data, dan tautan direktori.`,
  ];

  return new Response(lines.join('\n') + '\n', {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
    },
  });
}
