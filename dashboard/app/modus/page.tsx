import type { Metadata } from 'next';
import Link from 'next/link';
import { ModusTryButton } from '@/components/modus-try-button';
import { modusCatalog } from '@/lib/modus-catalog';
import { buildBreadcrumbSchema, buildFaqSchema, serializeJsonLd } from '@/lib/seo-schema';
import { getSiteOrigin } from '@/lib/site-url';

export const metadata: Metadata = {
  title: 'Ensiklopedia Modus Penipuan Digital Indonesia',
  description:
    'Pelajari 8 modus penipuan digital paling sering terjadi di Indonesia (file .APK, pinjol ilegal, phishing m-banking, crypto scam, loker palsu, bajak WA) dan uji contoh pesannya.',
  alternates: { canonical: '/modus' },
  openGraph: {
    type: 'website',
    locale: 'id_ID',
    siteName: 'SELIDIKI',
    title: 'Ensiklopedia Modus Penipuan Digital Indonesia · SELIDIKI',
    description:
      'Kenali ciri-ciri 8 modus penipuan digital teratas di Indonesia beserta langkah darurat dan alat cek instan.',
  },
};

const MODUS_INDEX_FAQS = [
  {
    question: 'Apa modus penipuan digital yang paling sering menyasar pengguna WhatsApp di Indonesia?',
    answer:
      'Pengiriman file .APK berkedok undangan nikah atau resi kurir, tautan phishing tarif transfer mobile banking, tawaran kerja paruh waktu like/subscribe, dan pengambilalihan akun via kode OTP.',
  },
  {
    question: 'Apakah pesan mencurigakan bisa diuji secara gratis di SELIDIKI?',
    answer:
      'Ya. Anda dapat menempelkan teks chat, tautan, nomor HP, atau rekening ke halaman Cek (/check) untuk melihat rincian indikator risiko secara gratis tanpa unggah kontak.',
  },
];

export default function ModusPage() {
  const origin = getSiteOrigin();
  const canonical = `${origin}/modus`;

  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      buildFaqSchema(MODUS_INDEX_FAQS),
      buildBreadcrumbSchema([
        [origin, 'Beranda'],
        [canonical, 'Ensiklopedia Modus Penipuan'],
      ]),
    ],
  };

  return (
    <div className="stack">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }} />

      <section className="hero">
        <p className="eyebrow">Ensiklopedia Anti-Scam · SELIDIKI Indonesia</p>
        <h1>Kenali Pola Modus Sebelum Transfer.</h1>
        <p>
          Pelajari 8 pola modus transaksi dan rekayasa sosial yang paling sering ditemukan di WhatsApp,
          Telegram, marketplace, dan SMS di Indonesia. Baca panduan lengkap atau uji contoh sintetisnya langsung di SELIDIKI Check.
        </p>
        <div className="form-actions" style={{ marginTop: '1.15rem' }}>
          <Link href="/check" className="btn accent">
            Buka Alat Pemeriksaan
          </Link>
          <Link href="/pinjol-ilegal" className="btn secondary" style={{ color: '#fffef7', borderColor: '#a6ca89' }}>
            Direktori Pinjol Ilegal OJK
          </Link>
          <Link href="/lapor" className="btn secondary" style={{ color: '#fffef7', borderColor: '#a6ca89' }}>
            Laporkan Indikasi Risiko
          </Link>
        </div>
      </section>

      <section className="modus-grid" aria-label="Daftar 8 modus penipuan digital Indonesia">
        {modusCatalog.map((item) => (
          <article key={item.slug} className="paper-card stack">
            <div>
              <p className="eyebrow">{item.code}</p>
              <h2 style={{ fontSize: '1.45rem', marginTop: '.35rem' }}>
                <Link href={`/modus/${item.slug}`} className="text-link">
                  {item.title}
                </Link>
              </h2>
              <p className="muted" style={{ marginTop: '.4rem' }}>
                {item.summary}
              </p>
            </div>

            <div className="divider stack">
              <h3>Tanda Bahaya Utama</h3>
              <ul className="modus-list">
                {item.redFlags.map((flag) => (
                  <li key={flag}>{flag}</li>
                ))}
              </ul>
            </div>

            <div className="divider stack">
              <h3>Langkah Verifikasi Aman</h3>
              <ul className="modus-list">
                {item.emergencySteps.slice(0, 2).map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ul>
            </div>

            <div className="divider stack">
              <p className="note" style={{ fontSize: '.85rem' }}>
                <strong>Contoh pesan sintetis:</strong> “{item.sampleText}”
              </p>
              <div className="form-actions">
                <ModusTryButton sampleText={item.sampleText} />
                <Link href={`/modus/${item.slug}`} className="btn secondary">
                  Panduan Lengkap →
                </Link>
              </div>
            </div>
          </article>
        ))}
      </section>

      <section className="paper-card stack" aria-labelledby="modus-faq-heading">
        <h2 id="modus-faq-heading">Pertanyaan Umum &amp; Transparansi</h2>
        {MODUS_INDEX_FAQS.map((faq) => (
          <div key={faq.question} className="divider stack">
            <h3>{faq.question}</h3>
            <p className="muted">{faq.answer}</p>
          </div>
        ))}
        <p className="note">
          <strong>Catatan transparansi:</strong> Seluruh contoh di atas adalah skenario edukasi sintetis tanpa PII nyata.
          Hasil pemeriksaan SELIDIKI adalah indikasi risiko berjenjang, bukan keputusan hukum. Pelajari{' '}
          <Link href="/metodologi" className="text-link">metodologi skor SELIDIKI</Link> atau ajukan koreksi di{' '}
          <Link href="/sanggah" className="text-link">halaman sanggahan</Link>.
        </p>
      </section>
    </div>
  );
}
