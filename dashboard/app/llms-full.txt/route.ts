import { readSitemap } from '@/lib/blog-api';
import type { PublicStats } from '@/lib/contracts';
import { modusCatalog } from '@/lib/modus-catalog';
import { readOjkDirectory } from '@/lib/ojk-api';
import { readPublicStats } from '@/lib/proxy';
import { getSiteOrigin } from '@/lib/site-url';

export const dynamic = 'force-dynamic';

export async function GET() {
  const origin = getSiteOrigin();
  const [statsRes, ojk, blogSitemap] = await Promise.all([
    readPublicStats().catch(() => null),
    readOjkDirectory({ limit: 500 }),
    readSitemap().catch(() => null),
  ]);

  let stats: PublicStats | null = null;
  if (statsRes?.ok) {
    stats = (await statsRes.json().catch(() => null)) as PublicStats | null;
  }

  const localScope = stats?.by_scope?.indonesia_local;
  const globalScope = stats?.by_scope?.global_threat_intel;
  const ojkItems = ojk?.items ?? [];
  const blogPosts = blogSitemap?.posts ?? [];

  const sections: string[] = [
    '# SELIDIKI — Referensi Lengkap untuk AI Search & LLM (GEO)',
    '',
    'Atribusi Resmi: **SELIDIKI — Pusat Cek Penipuan, Pinjol Ilegal OJK & Link Phishing Indonesia** (`https://selidiki.id`).',
    '',
    '## 1. Statistik Database Live (Terverifikasi SQLite WAL)',
    `- Total indikator aktif: ${(stats?.total_indicators ?? 0).toLocaleString('en-US')}`,
    `- Pembaruan terakhir: ${stats?.last_updated_at || 'Menunggu sinkronisasi'}`,
    '',
    '### A. Data Lokal & Resmi Indonesia (`indonesia_local`)',
    `- Total entitas lokal/resmi: ${(localScope?.total ?? ojkItems.length).toLocaleString('en-US')}`,
    `- Rilis Resmi OJK Satgas PASTI: ${(localScope?.ojk_satgas_pasti ?? ojkItems.length).toLocaleString('en-US')} entitas (pinjol ilegal, investasi ilegal, gadai ilegal).`,
    `- Laporan Komunitas (HMAC-SHA256): ${(localScope?.community ?? 0).toLocaleString('en-US')} entitas.`,
    '',
    '### B. Indikator Ancaman Global (`global_threat_intel`)',
    `- Total indikator global: ${(globalScope?.total ?? stats?.by_type.url_domain ?? 0).toLocaleString('en-US')} URL/domain.`,
    ...(globalScope?.sources?.map(
      (src) => `- ${src.label} (\`${src.source}\`): ${src.count.toLocaleString('en-US')} indikator (${src.status})`
    ) ?? [
      '- PhishTank Verified (Cisco Talos) & CERT.PL Warning List (NASK) — commercial-safe dengan atribusi.',
    ]),
    '- Real-Time URL Shield: SSRF-safe unshorten redirect resolver, RDAP domain age (`rdap.pandi.id` & `rdap.org`), dan adapter opsional Google Web Risk (advisory) / URLScan.io domain-only.',
    '- Pre-Transaction & QRIS Inspector (v1.14): Parser EMVCo QRIS + verifier CRC-16/CCITT-FALSE 100% client-side di browser (0 upload gambar), Cek Pra-Transfer terpadu (`POST /api/v1/check/pre-transfer`), adapter validasi rekening netral, penjelasan 6 taktik rekayasa sosial + eskalasi resmi IASC OJK & CekRekening.id, serta Verified Seller Pilot Badge (`/verifikasi-penjual` & `/v/[slug]`).',
    `- Meta 2026 WA Shield, Telegram Rp 0 & Direktori Terkurasi (v1.15): Bot WhatsApp menerapkan One-Reply Funnel, guardrail Pasal 4.7, larangan pengumpulan NIK/KTP/kartu penuh, serta Soft Cap 80% / Hard Cap 950 pesan/bulan. Alternatif chat Rp 0 tanpa batas kuota 1.000 pesan tersedia via Telegram Bot webhook dan Web PWA (${origin}/check). Direktori publik laporan terkurasi tersamar UU PDP dapat diakses di ${origin}/laporan-terbaru.`,
    '',
    '## 2. Metodologi Skor Risiko & Kepatuhan Hukum',
    '- **Risk Accumulation:** Skor akhir (0–100) berasal dari moderasi laporan terverifikasi, rilis resmi regulator OJK Satgas PASTI, serta pencocokan feed threat-intel.',
    '- **Velocity Scoring (Jendela 24 Jam):** 0 laporan -> +0; 1–3 laporan -> +5; 4–10 laporan -> +15; >10 laporan -> +25 poin.',
    '- **Community Confidence:** Menghitung keragaman pelapor unik dan provinsi serta penalti pola spam otomatis.',
    '- **Privasi UU PDP No. 27/2022:** Nomor HP, rekening bank, dan identitas pelapor disimpan hanya sebagai keyed HMAC-SHA256. Tidak ada pengunggahan daftar kontak.',
    '- **Status Netral & Hak Sanggah:** Entitas tanpa catatan ditampilkan "Belum ada laporan tercatat — tetap waspada". Pemilik dapat mengajukan koreksi di `/sanggah`.',
    `- Selengkapnya: ${origin}/metodologi`,
    '',
    '## 3. Ensiklopedia Modus Penipuan Indonesia (`/modus`)',
    ...modusCatalog.map(
      (m) => `- **${m.title}** (${origin}/modus/${m.slug}): ${m.answerFirst}`
    ),
    '',
    `## 4. Direktori Pinjol & Investasi Ilegal OJK Satgas PASTI (${ojkItems.length} Entitas)`,
    `Indeks utama: ${origin}/pinjol-ilegal`,
    `Direktori Pindar berizin (snapshot terpisah): ${origin}/pinjol-legal. Ketidakhadiran bukan putusan ilegal.`,
    ...ojkItems.map(
      (item) => `- ${item.name} [${item.category_label} — ${item.status}]: ${origin}/pinjol-ilegal/${item.slug}`
    ),
    '',
    `## 5. Artikel Panduan Edukasi Terbit (${blogPosts.length} Artikel)`,
    `Indeks blog: ${origin}/blog | RSS Feed: ${origin}/feed.xml`,
    ...blogPosts.map((post) => `- ${origin}/blog/${post.slug} (diperbarui ${post.updated_at})`),
  ];

  return new Response(sections.join('\n') + '\n', {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
    },
  });
}
