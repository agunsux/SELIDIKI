import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import { BotStrip } from '@/components/bot-strip';
import { OjkDirectoryBrowser } from '@/components/ojk-directory-browser';
import { getBotLinks } from '@/lib/bot-links';
import { readOjkDirectory } from '@/lib/ojk-api';
import {
  buildBreadcrumbSchema,
  buildDatasetSchema,
  buildFaqSchema,
  serializeJsonLd,
} from '@/lib/seo-schema';
import { getSiteOrigin } from '@/lib/site-url';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Daftar Pinjol Ilegal & Investasi Ilegal Resmi OJK Satgas PASTI',
  description:
    'Direktori terkurasi entitas pinjaman online ilegal, investasi bodong, dan gadai ilegal berdasarkan rilis resmi Satgas PASTI OJK. Cek status legalitas sebelum bertransaksi.',
  alternates: { canonical: '/pinjol-ilegal' },
  openGraph: {
    type: 'website',
    locale: 'id_ID',
    siteName: 'SELIDIKI',
    title: 'Daftar Pinjol Ilegal & Investasi Ilegal Resmi OJK Satgas PASTI',
    description:
      'Cek daftar pinjol ilegal, investasi ilegal, dan gadai ilegal berdasarkan rilis publik OJK Satgas PASTI di Indonesia.',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Daftar Pinjol Ilegal & Investasi Ilegal OJK Satgas PASTI · SELIDIKI',
    description: 'Direktori entitas keuangan tidak berizin OJK berdasarkan rilis resmi Satgas PASTI.',
  },
};

const OJK_FAQS = [
  {
    question: 'Apa sumber daftar pinjol ilegal dan investasi ilegal di halaman ini?',
    answer:
      'Seluruh entitas yang tercantum berasal dari rilis publik resmi Satgas Pemberantasan Aktivitas Keuangan Ilegal (Satgas PASTI) OJK. SELIDIKI tidak mengambil data dari direktori kompetitor.',
  },
  {
    question: 'Bagaimana jika nama pinjol tidak ditemukan dalam daftar Satgas PASTI?',
    answer:
      'Tidak muncul dalam daftar ini bukan berarti otomatis berizin. Selalu pastikan status legalitas penyelenggara fintech P2P lending melalui Kontak OJK 157 atau WhatsApp resmi OJK 081-157-157-157.',
  },
  {
    question: 'Apa yang harus dilakukan jika terlanjur diteror oleh pinjol ilegal?',
    answer:
      'Simpan bukti chat dan nomor penagih, cabut izin akses kontak/penyimpanan aplikasi, jangan melakukan pembayaran ke rekening pribadi yang mencurigakan, dan laporkan ke satgaspasti@ojk.go.id serta kepolisian.',
  },
];

export default async function PinjolIlegalDirectoryPage() {
  await connection();
  const origin = getSiteOrigin();
  const canonical = `${origin}/pinjol-ilegal`;
  const [directory, bots] = await Promise.all([
    readOjkDirectory({ limit: 300 }),
    Promise.resolve(getBotLinks()),
  ]);

  const items = directory?.items ?? [];
  const counts = directory?.countsByCategory ?? {
    total: items.length,
    pinjol_ilegal: 0,
    investasi_ilegal: 0,
    gadai_ilegal: 0,
  };

  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      buildDatasetSchema({
        origin,
        id: 'ojk-satgas-pasti-dataset',
        name: 'Direktori Pinjol Ilegal & Entitas Keuangan Ilegal OJK Satgas PASTI — SELIDIKI',
        description:
          'Kumpulan data publik terstruktur entitas pinjaman online ilegal, investasi ilegal, dan pergadaian ilegal berdasarkan rilis resmi Satgas PASTI OJK.',
        url: canonical,
        keywords: [
          'pinjol ilegal OJK',
          'Satgas PASTI OJK',
          'investasi ilegal Indonesia',
          'gadai ilegal',
          'daftar entitas ilegal OJK',
        ],
      }),
      buildFaqSchema(OJK_FAQS),
      buildBreadcrumbSchema([
        [origin, 'Beranda'],
        [canonical, 'Direktori Pinjol & Investasi Ilegal OJK'],
      ]),
    ],
  };

  return (
    <div className="stack">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }} />

      <section className="hero">
        <p className="eyebrow">Data Lokal &amp; Resmi Indonesia · OJK Satgas PASTI</p>
        <h1>Direktori Pinjol &amp; Investasi Ilegal OJK.</h1>
        <Link href="/pinjol-legal" className="text-link">Cari Pindar berizin di direktori terpisah</Link>
        <p>
          Periksa nama aplikasi pinjaman online, skema investasi, atau layanan gadai yang telah diumumkan
          <strong> tidak berizin dan dihentikan</strong> oleh Satgas Pemberantasan Aktivitas Keuangan Ilegal
          (Satgas PASTI) OJK.
        </p>
        <div className="form-actions" style={{ marginTop: '1.15rem' }}>
          <Link href="/check" className="btn accent">
            Cek Nomor / Tautan / Entitas ↗
          </Link>
          <Link href="/modus/pinjol-ilegal-teror-dc" className="btn secondary" style={{ color: '#fffef7', borderColor: '#a6ca89' }}>
            Panduan Hadapi Teror Pinjol Ilegal
          </Link>
        </div>
      </section>

      <section className="kpi-grid" aria-label="Ringkasan kategori entitas OJK Satgas PASTI">
        <article className="kpi-card">
          <span className="eyebrow">Total Entitas Terkurasi</span>
          <strong className="kpi-value">{counts.total.toLocaleString('id-ID')}</strong>
          <span className="kpi-sub">Rilis publik Satgas PASTI OJK</span>
        </article>
        <article className="kpi-card">
          <span className="eyebrow">Pinjol Ilegal</span>
          <strong className="kpi-value">{counts.pinjol_ilegal.toLocaleString('id-ID')}</strong>
          <span className="kpi-sub">Pinjaman daring tanpa izin OJK</span>
        </article>
        <article className="kpi-card">
          <span className="eyebrow">Investasi Ilegal</span>
          <strong className="kpi-value">{counts.investasi_ilegal.toLocaleString('id-ID')}</strong>
          <span className="kpi-sub">Skema investasi &amp; impersonasi</span>
        </article>
        <article className="kpi-card">
          <span className="eyebrow">Gadai Ilegal</span>
          <strong className="kpi-value">{counts.gadai_ilegal.toLocaleString('id-ID')}</strong>
          <span className="kpi-sub">Pergadaian tanpa izin UU P2SK</span>
        </article>
      </section>

      <BotStrip telegramUrl={bots.telegramUrl} whatsappUrl={bots.whatsappUrl} />

      <OjkDirectoryBrowser items={items} />

      <section className="paper-card stack" aria-labelledby="ojk-faq-title">
        <div>
          <p className="eyebrow">Pertanyaan Umum · Verifikasi Resmi</p>
          <h2 id="ojk-faq-title">FAQ Pinjol &amp; Investasi Ilegal OJK</h2>
        </div>
        {OJK_FAQS.map((item) => (
          <div key={item.question} className="divider stack">
            <h3>{item.question}</h3>
            <p className="muted">{item.answer}</p>
          </div>
        ))}
        <div className="form-actions divider">
          <Link href="/metodologi" className="btn secondary">
            Pelajari Metodologi Skor SELIDIKI
          </Link>
          <Link href="/lapor" className="btn secondary">
            Laporkan Nomor / Rekening Terkait
          </Link>
          <Link href="/sanggah" className="btn secondary">
            Ajukan Koreksi Data
          </Link>
        </div>
      </section>
    </div>
  );
}
