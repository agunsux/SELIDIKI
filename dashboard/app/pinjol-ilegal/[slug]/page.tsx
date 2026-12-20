import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { BotStrip } from '@/components/bot-strip';
import { getBotLinks } from '@/lib/bot-links';
import { readOjkEntity } from '@/lib/ojk-api';
import { buildOjkEntityFaqs, getOjkCategoryGuide } from '@/lib/ojk-content';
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
  const canonical = `${getSiteOrigin()}/pinjol-ilegal/${entity.slug}`;
  const title = `Status Legalitas ${entity.name} (${entity.category_label}) — ${entity.authority}`;
  const description = `Apakah ${entity.name} terdaftar di OJK? Cek status resmi ${entity.name} (${entity.status}), ciri risiko ${entity.category_label.toLowerCase()}, langkah darurat, dan kanal pelaporan resmi.`;

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      type: 'article',
      locale: 'id_ID',
      siteName: 'SELIDIKI',
      url: canonical,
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
  const guide = getOjkCategoryGuide(entity.category);
  const faqs = buildOjkEntityFaqs(entity, guide);

  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      buildArticleSchema({
        origin,
        url: canonical,
        headline: `Status Resmi ${entity.name}: ${entity.status}`,
        description: guide.riskSummaryLead(entity),
        keywords: `${entity.name}, ${entity.category_label}, ${entity.authority}, cek legalitas OJK`,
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
        <Link href="/pinjol-legal">Cek Pindar Berizin OJK</Link>
      </nav>

      <header className="section-head">
        <p className="eyebrow">Rilis Resmi · {entity.authority} · {entity.category_label}</p>
        <h1>{entity.name}</h1>
        <p className="note warning">
          <strong>Jawaban Cepat — Apakah {entity.name} terdaftar di OJK?</strong>{' '}
          Tidak. Berdasarkan rilis resmi {entity.authority} ({entity.release_period}),{' '}
          <strong>{entity.name}</strong> termasuk kategori <strong>{entity.category_label}</strong>{' '}
          dengan status <strong>{entity.status}</strong> (tanpa izin resmi OJK).
        </p>
      </header>

      <section className="paper-card stack" aria-labelledby="ojk-fact-table">
        <h2 id="ojk-fact-table">Ringkasan Status Resmi &amp; Tabel Fakta</h2>
        <div className="table-wrap">
          <table className="data-table">
            <tbody>
              <tr>
                <th>Nama Entitas</th>
                <td><strong>{entity.name}</strong></td>
              </tr>
              <tr>
                <th>Alias / Varian Nama</th>
                <td>
                  {entity.aliases.length > 0
                    ? entity.aliases.join(', ')
                    : `Tidak ada alias lain tercatat untuk ${entity.name}`}
                </td>
              </tr>
              <tr>
                <th>Kategori Pelanggaran</th>
                <td><span className="pill">{entity.category_label}</span></td>
              </tr>
              <tr>
                <th>Status Izin Resmi</th>
                <td><span className="pill state red">{entity.status}</span></td>
              </tr>
              <tr>
                <th>Otoritas Penindak</th>
                <td>{entity.authority}</td>
              </tr>
              <tr>
                <th>Periode Rilis</th>
                <td className="mono">{entity.release_period}</td>
              </tr>
              <tr>
                <th>Domain / Aplikasi Terkait</th>
                <td>
                  {entity.domains.length > 0
                    ? <span className="mono">{entity.domains.join(', ')}</span>
                    : 'Tidak dicantumkan dalam rilis ini — tetap waspadai tautan baru atau file .APK.'}
                </td>
              </tr>
              <tr>
                <th>Ringkasan Risiko</th>
                <td>{entity.risk_summary}</td>
              </tr>
              <tr>
                <th>Catatan Sumber</th>
                <td>{entity.source_note}</td>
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
          <Link href="/check" className="btn accent">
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

      <section className="paper-card stack" aria-labelledby="ojk-risk-analysis">
        <h2 id="ojk-risk-analysis">{guide.riskHeading}</h2>
        <p>{guide.riskSummaryLead(entity)}</p>
        <ul className="modus-list">
          {guide.modusPatterns.map((pattern) => (
            <li key={pattern}>{pattern}</li>
          ))}
        </ul>
        <p className="note">
          <strong>Perbandingan dengan layanan resmi:</strong> {guide.legalComparison}
        </p>
      </section>

      <section className="paper-card stack" aria-labelledby="ojk-action-title">
        <h2 id="ojk-action-title">{guide.emergencyHeading}</h2>
        <ol className="modus-list">
          {guide.emergencySteps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <p className="muted">
          <strong>Kanal Pelaporan Resmi:</strong> {guide.reportingChannels}
        </p>
      </section>

      <BotStrip telegramUrl={bots.telegramUrl} whatsappUrl={bots.whatsappUrl} />

      <section className="paper-card stack" aria-labelledby="ojk-entity-faq">
        <h2 id="ojk-entity-faq">Pertanyaan Umum Seputar {entity.name}</h2>
        {faqs.map((item) => (
          <div key={item.question} className="divider stack">
            <h3>{item.question}</h3>
            <p className="muted">{item.answer}</p>
          </div>
        ))}
      </section>

      <section className="paper-card stack" aria-labelledby="ojk-guides-title">
        <h2 id="ojk-guides-title">Panduan &amp; Artikel Terkait {entity.category_label}</h2>
        <div className="inline">
          {[...guide.relatedModus, ...guide.relatedArticles, guide.crossDirectoryLink].map((item) => (
            <Link key={item.href} href={item.href} className="btn secondary">
              {item.label}
            </Link>
          ))}
        </div>
        <div className="form-actions divider">
          <Link href="/metodologi" className="text-link">
            Metodologi verifikasi data SELIDIKI →
          </Link>
          <Link href="/modus" className="text-link">
            Ensiklopedia modus penipuan →
          </Link>
          <Link href="/blog" className="text-link">
            Semua artikel edukasi →
          </Link>
        </div>
      </section>

      {related.length > 0 && (
        <section className="paper-card stack" aria-labelledby="ojk-related-title">
          <h2 id="ojk-related-title">Entitas {entity.category_label} Lainnya</h2>
          <p className="muted">
            Telusuri entitas lain dalam kategori {entity.category_label} berdasarkan rilis resmi {entity.authority}:
          </p>
          <div className="inline">
            {related.map((item) => (
              <Link key={item.slug} href={`/pinjol-ilegal/${item.slug}`} className="btn secondary">
                {item.name}
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
