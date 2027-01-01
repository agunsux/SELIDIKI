import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import { ScamDirectoryBrowser } from '@/components/scam-directory-browser';
import type { ScamDirectoryResponse } from '@/lib/contracts';
import { readScamDirectory } from '@/lib/proxy';
import {
  buildBreadcrumbSchema,
  buildDatasetSchema,
  serializeJsonLd,
} from '@/lib/seo-schema';
import { getSiteOrigin } from '@/lib/site-url';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Direktori Laporan Scam Terbaru (Tersamar UU PDP)',
  description:
    'Daftar laporan rekening bank, nomor WhatsApp/HP, tautan phishing, dan entitas ilegal OJK/Bappebti yang terkurasi dan disamarkan sesuai UU PDP No. 27/2022.',
  alternates: { canonical: '/laporan-terbaru' },
};

const EMPTY_DIRECTORY: ScamDirectoryResponse = {
  total: 0,
  limit: 25,
  offset: 0,
  type: 'all',
  queryMatchedByHash: false,
  countsByType: {
    all: 0,
    bank_account: 0,
    phone: 0,
    url_domain: 0,
    illegal_entity: 0,
  },
  items: [],
  privacyNotice:
    'Sesuai UU PDP No. 27/2022, nomor HP/WhatsApp dan nomor rekening hanya disimpan sebagai keyed HMAC-SHA256 dan ditampilkan dalam format tersamar.',
  disclaimer:
    'Seluruh entri komunitas berstatus faktual hasil tinjauan moderasi atau rilis resmi regulator, bukan vonis hukum sepihak. Pemilik entitas berhak mengajukan sanggahan.',
};

export default async function LaporanTerbaruPage() {
  await connection();
  const origin = getSiteOrigin();
  const canonical = `${origin}/laporan-terbaru`;

  let initialData: ScamDirectoryResponse = EMPTY_DIRECTORY;
  let live = false;
  try {
    const res = await readScamDirectory({ type: 'all', limit: 25, offset: 0 });
    if (res.ok) {
      initialData = (await res.json()) as ScamDirectoryResponse;
      live = true;
    }
  } catch {
    // Graceful empty fallback
  }

  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      buildDatasetSchema({
        origin,
        id: 'scam-directory-dataset',
        name: 'Direktori Laporan Scam Terkurasi SELIDIKI Indonesia (Tersamar UU PDP)',
        description:
          'Daftar laporan komunitas terverifikasi moderasi dan rilis resmi regulator (OJK Satgas PASTI & Bappebti) dalam format tersamar aman UU PDP No. 27/2022.',
        url: canonical,
        keywords: [
          'daftar rekening bermasalah',
          'cek nomor whatsapp indikasi penipuan',
          'direktori phishing Indonesia',
          'OJK Satgas PASTI',
        ],
      }),
      buildBreadcrumbSchema([
        [origin, 'Beranda'],
        [canonical, 'Direktori Laporan Terbaru'],
      ]),
    ],
  };

  return (
    <div className="stack">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }} />
      <header className="section-head">
        <p className="eyebrow">Direktori Publik Terkurasi · Aman UU PDP No. 27/2022</p>
        <h1>Daftar Laporan Scam Terbaru</h1>
        <p>
          Pantau entri terverifikasi moderasi dan rilis resmi regulator (rekening bank, nomor WhatsApp/HP, link/domain phishing, serta entitas ilegal OJK &amp; Bappebti). Seluruh data pribadi ditampilkan dalam format tersamar — tidak pernah mengekspos nomor mentah atau identitas pelapor.
        </p>
      </header>

      {!live && (
        <p className="note warning">
          Koneksi ke API direktori sedang disinkronkan. Muat ulang beberapa saat lagi jika daftar belum tampil.
        </p>
      )}

      <ScamDirectoryBrowser initialData={initialData} />

      <section className="note stack" style={{ gap: '0.5rem' }}>
        <p style={{ margin: 0 }}>{initialData.privacyNotice}</p>
        <p style={{ margin: 0 }}>{initialData.disclaimer}</p>
        <div className="form-actions">
          <Link href="/lapor" className="btn">Laporkan Multi-Entitas (WA + Rekening + Link)</Link>
          <Link href="/pinjol-ilegal" className="btn secondary">Direktori OJK Satgas PASTI</Link>
          <Link href="/radar" className="btn secondary">Radar Modus</Link>
          <Link href="/sanggah" className="btn secondary">Ajukan Sanggahan</Link>
        </div>
      </section>
    </div>
  );
}
