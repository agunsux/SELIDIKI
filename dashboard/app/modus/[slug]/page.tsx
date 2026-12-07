import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ModusTryButton } from '@/components/modus-try-button';
import { getModusBySlug, modusCatalog } from '@/lib/modus-catalog';
import {
  buildArticleSchema,
  buildBreadcrumbSchema,
  buildFaqSchema,
  serializeJsonLd,
} from '@/lib/seo-schema';
import { getSiteOrigin } from '@/lib/site-url';

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return modusCatalog.map((item) => ({ slug: item.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const modus = getModusBySlug(slug);
  if (!modus) {
    return { robots: { index: false, follow: false } };
  }

  const canonical = `/modus/${modus.slug}`;
  return {
    title: modus.title,
    description: modus.answerFirst,
    alternates: { canonical },
    openGraph: {
      type: 'article',
      locale: 'id_ID',
      siteName: 'SELIDIKI',
      title: `${modus.title} · SELIDIKI`,
      description: modus.answerFirst,
      modifiedTime: modus.updatedAt,
    },
    twitter: {
      card: 'summary',
      title: modus.title,
      description: modus.answerFirst,
    },
  };
}

export default async function ModusDetailPage({ params }: Props) {
  const { slug } = await params;
  const modus = getModusBySlug(slug);
  if (!modus) notFound();

  const origin = getSiteOrigin();
  const canonical = `${origin}/modus/${modus.slug}`;
  const related = modus.relatedSlugs
    .map((relSlug) => getModusBySlug(relSlug))
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      buildArticleSchema({
        origin,
        url: canonical,
        headline: modus.title,
        description: modus.answerFirst,
        keywords: modus.keywords,
        datePublished: modus.updatedAt,
        dateModified: modus.updatedAt,
      }),
      buildFaqSchema(modus.faq),
      buildBreadcrumbSchema([
        [origin, 'Beranda'],
        [`${origin}/modus`, 'Ensiklopedia Modus'],
        [canonical, modus.shortTitle],
      ]),
    ],
  };

  return (
    <div className="stack">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }} />

      <nav className="blog-actions" aria-label="Jejak navigasi">
        <Link href="/modus">← Semua Modus Penipuan</Link>
      </nav>

      <header className="section-head">
        <p className="eyebrow">{modus.code} · Panduan Edukasi SELIDIKI</p>
        <h1>{modus.title}</h1>
        <div className="note">
          <p>
            <strong>Ringkasan Cepat:</strong> {modus.answerFirst}
          </p>
        </div>
      </header>

      <section className="paper-card stack" aria-labelledby="pattern-table-heading">
        <h2 id="pattern-table-heading">Ciri-Ciri &amp; Pola Pesan Umum</h2>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Pola Modus</th>
                <th>Contoh Sintetis (Non-PII)</th>
                <th>Sinyal Mesin Aturan</th>
              </tr>
            </thead>
            <tbody>
              {modus.patternRows.map((row) => (
                <tr key={row.pattern}>
                  <td><strong>{row.pattern}</strong></td>
                  <td>{row.example}</td>
                  <td className="mono">{row.riskSignal}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="pair">
        <section className="paper-card stack" aria-labelledby="redflags-heading">
          <h2 id="redflags-heading">Tanda Bahaya yang Wajib Diwaspadai</h2>
          <ul className="modus-list">
            {modus.redFlags.map((flag) => (
              <li key={flag}>{flag}</li>
            ))}
          </ul>
        </section>

        <section className="paper-card stack" aria-labelledby="emergency-heading">
          <h2 id="emergency-heading">Langkah Darurat Jika Sudah Terlanjur Klik / Transfer</h2>
          <ol className="modus-list">
            {modus.emergencySteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </section>
      </div>

      <section className="paper-card stack" aria-labelledby="try-sample-heading">
        <h2 id="try-sample-heading">Uji Contoh Pesan Ini di SELIDIKI Check</h2>
        <p className="note mono" style={{ fontSize: '.88rem' }}>
          “{modus.sampleText}”
        </p>
        <div className="form-actions">
          <ModusTryButton sampleText={modus.sampleText} />
          <Link href="/check" className="btn secondary">
            Buka Meja Cek Kosong
          </Link>
          <Link href="/pinjol-ilegal" className="btn secondary">
            Direktori Pinjol Ilegal OJK
          </Link>
        </div>
      </section>

      <section className="paper-card stack" aria-labelledby="modus-detail-faq">
        <h2 id="modus-detail-faq">Pertanyaan yang Sering Diajukan</h2>
        {modus.faq.map((item) => (
          <div key={item.question} className="divider stack">
            <h3>{item.question}</h3>
            <p className="muted">{item.answer}</p>
          </div>
        ))}
      </section>

      {related.length > 0 && (
        <section className="paper-card stack" aria-labelledby="modus-related-heading">
          <h2 id="modus-related-heading">Modus Terkait &amp; Rujukan Lainnya</h2>
          <div className="inline">
            {related.map((entry) => (
              <Link key={entry.slug} href={`/modus/${entry.slug}`} className="btn secondary">
                {entry.shortTitle}
              </Link>
            ))}
          </div>
          <div className="form-actions divider">
            <Link href="/metodologi" className="text-link">
              Metodologi Skor SELIDIKI →
            </Link>
            <Link href="/radar" className="text-link">
              Statistik Radar Modus →
            </Link>
            <Link href="/blog" className="text-link">
              Artikel Edukasi Terbaru →
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
