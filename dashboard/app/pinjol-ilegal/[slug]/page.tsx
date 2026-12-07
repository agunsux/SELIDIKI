import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { BotStrip } from '@/components/bot-strip';
import { getBotLinks } from '@/lib/bot-links';
import { readOjkEntity } from '@/lib/ojk-api';
import {
  buildArticleSchema,
  buildBreadcrumbSchema,
  buildFaqSchema,
  serializeJsonLd,
} from '@/lib/seo-schema';
import { getSiteOrigin } from '@/lib/site-url';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const data = await readOjkEntity(slug);
  if (!data) {
    return { robots: { index: false, follow: false } };
  }

  const { entity } = data;
  const canonical = `/pinjol-ilegal/${entity.slug}`;
  const title = `Status Legalitas ${entity.name} (${entity.category_label}) — OJK Satgas PASTI`;
  const description = `Apakah ${entity.name} terdaftar di OJK? Cek status resmi ${entity.name} berdasarkan rilis Satgas PASTI OJK (${entity.status}), ciri risiko, dan langkah pelaporan.`;

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      type: 'article',
      locale: 'id_ID',
      siteName: 'SELIDIKI',
      title,
      description,
    },
    twitter: {
      card: 'summary',
      title,
      description,
    },
  };
}

export default async function PinjolIlegalDetailPage({ params }: Props) {
  await connection();
  const { slug } = await params;
  const [data, bots] = await Promise.all([
    readOjkEntity(slug),
    Promise.resolve(getBotLinks()),
  ]);

  if (!data) notFound();

  const { entity, related } = data;
  const origin = getSiteOrigin();
  const canonical = `${origin}/pinjol-ilegal/${entity.slug}`;

  const faqs = [
    {
      question: `Apakah ${entity.name} terdaftar dan berizin di OJK?`,
      answer: `Tidak. Berdasarkan rilis publik resmi ${entity.authority} (${entity.release_period}), ${entity.name} dikategorikan sebagai ${entity.category_label} dengan status "${entity.status}".`,
    },
    {
      question: `Apa yang harus dilakukan jika sudah telanjur berinteraksi atau diteror oleh ${entity.name}?`,
      answer:
        'Hentikan pembayaran baru ke rekening yang tidak jelas, simpan tangkapan layar percakapan serta nomor pengirim, cabut izin akses aplikasi di ponsel, dan laporkan ke Kontak OJK 157 atau satgaspasti@ojk.go.id.',
    },
  ];

  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      buildArticleSchema({
        origin,
        url: canonical,
        headline: `Status Resmi ${entity.name}: ${entity.status}`,
        description: entity.risk_summary,
        keywords: `${entity.name}, ${entity.category_label}, OJK Satgas PASTI, cek legalitas`,
      }),
      buildFaqSchema(faqs),
      buildBreadcrumbSchema([
        [origin, 'Beranda'],
        [`${origin}/pinjol-ilegal`, 'Direktori Pinjol & Investasi Ilegal OJK'],
        [canonical, entity.name],
      ]),
    ],
  };

  return (
    <div className="stack">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }} />

      <nav className="blog-actions" aria-label="Jejak navigasi">
        <Link href="/pinjol-ilegal">← Semua Daftar OJK Satgas PASTI</Link>
      </nav>

      <header className="section-head">
        <p className="eyebrow">Rilis Resmi · {entity.authority} · {entity.category_label}</p>
        <h1>{entity.name}</h1>
        <p className="note warning">
          <strong>Jawaban Cepat — Apakah {entity.name} terdaftar di OJK?</strong>{' '}
          Berdasarkan rilis resmi {entity.authority} ({entity.release_period}),{' '}
          <strong>{entity.name}</strong> termasuk kategori <strong>{entity.category_label}</strong>{' '}
          dengan status <strong>{entity.status}</strong> (tidak memiliki izin resmi OJK).
        </p>
      </header>

      <section className="paper-card stack" aria-labelledby="ojk-fact-table">
        <h2 id="ojk-fact-table">Tabel Fakta Status Otoritas</h2>
        <div className="table-wrap">
          <table className="data-table">
            <tbody>
              <tr>
                <th>Nama Entitas</th>
                <td><strong>{entity.name}</strong></td>
              </tr>
              <tr>
                <th>Alias / Nama Lain</th>
                <td>{entity.aliases.length > 0 ? entity.aliases.join(', ') : 'Tidak ada alias tercatat'}</td>
              </tr>
              <tr>
                <th>Kategori</th>
                <td><span className="pill">{entity.category_label}</span></td>
              </tr>
              <tr>
                <th>Status Resmi</th>
                <td><span className="pill state red">{entity.status}</span></td>
              </tr>
              <tr>
                <th>Otoritas Sumber</th>
                <td>{entity.authority} ({entity.release_period})</td>
              </tr>
              <tr>
                <th>Ringkasan Risiko</th>
                <td>{entity.risk_summary}</td>
              </tr>
              <tr>
                <th>Rujukan Resmi</th>
                <td>
                  <a href={entity.source_reference} target="_blank" rel="noopener noreferrer" className="text-link">
                    {entity.source_reference} ↗
                  </a>{' '}
                  · {data.verificationChannels}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="form-actions">
          <Link href={`/check?q=${encodeURIComponent(entity.name)}`} className="btn accent">
            Cek Nomor / Tautan Terkait di Meja Cek ↗
          </Link>
          <Link href="/lapor" className="btn secondary">
            Laporkan Nomor / Rekening Terkait
          </Link>
          <Link href="/sanggah" className="btn secondary">
            Ajukan Koreksi / Sanggahan
          </Link>
        </div>
      </section>

      <section className="paper-card stack" aria-labelledby="ojk-action-title">
        <h2 id="ojk-action-title">Langkah Jika Sudah Telanjur Diteror atau Menginstal Aplikasi</h2>
        <ol className="modus-list">
          <li>Jangan memasang atau membuka file <code>.apk</code> di luar toko aplikasi resmi, dan segera cabut izin akses Kontak, SMS, serta Penyimpanan.</li>
          <li>Simpan seluruh bukti percakapan, nomor WhatsApp penagih, serta nomor rekening tujuan tanpa membagikan kode OTP atau PIN kepada siapa pun.</li>
          <li>Verifikasi dan laporkan aktivitas keuangan ilegal langsung ke <strong>Kontak OJK 157</strong>, WhatsApp resmi OJK <strong>081-157-157-157</strong>, atau email <code>satgaspasti@ojk.go.id</code>.</li>
        </ol>
      </section>

      <BotStrip telegramUrl={bots.telegramUrl} whatsappUrl={bots.whatsappUrl} />

      <section className="paper-card stack" aria-labelledby="ojk-entity-faq">
        <h2 id="ojk-entity-faq">Pertanyaan Umum</h2>
        {faqs.map((item) => (
          <div key={item.question} className="divider stack">
            <h3>{item.question}</h3>
            <p className="muted">{item.answer}</p>
          </div>
        ))}
      </section>

      {related.length > 0 && (
        <section className="paper-card stack" aria-labelledby="ojk-related-title">
          <h2 id="ojk-related-title">Entitas {entity.category_label} Lainnya</h2>
          <div className="inline">
            {related.map((item) => (
              <Link key={item.slug} href={`/pinjol-ilegal/${item.slug}`} className="btn secondary">
                {item.name}
              </Link>
            ))}
          </div>
          <div className="form-actions divider">
            <Link href="/modus/pinjol-ilegal-teror-dc" className="text-link">
              Baca panduan lengkap modus pinjol ilegal →
            </Link>
            <Link href="/metodologi" className="text-link">
              Cara SELIDIKI memverifikasi data →
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
