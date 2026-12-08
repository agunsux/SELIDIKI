import type { Metadata } from 'next';
import Link from 'next/link';
import { readPindarDirectory } from '@/lib/ojk-api';
import { buildBreadcrumbSchema, buildDatasetSchema, buildFaqSchema, serializeJsonLd } from '@/lib/seo-schema';
import { getSiteOrigin } from '@/lib/site-url';

const title = 'Daftar Pinjol Legal OJK (Pindar Berizin)';
const description = 'Cari nama merek, perusahaan, atau domain Pindar dalam direktori OJK dan lihat tanggal serta sumber verifikasinya.';
const faqs = [
  { question: 'Apa arti tercantum di direktori ini?', answer: 'Penyelenggara tercantum pada snapshot OJK yang dirujuk. Periksa status terkini dan cocokkan domain langsung melalui OJK sebelum bertransaksi.' },
  { question: 'Apakah nama yang tidak ditemukan pasti ilegal?', answer: 'Tidak. Data ini bukan daftar real-time. Ketidakhadiran bukan putusan ilegal, seperti halnya kemiripan nama bukan bukti bahwa sebuah tautan resmi.' },
];
export const metadata: Metadata = { title, description, alternates: { canonical: '/pinjol-legal' }, openGraph: { title, description, locale: 'id_ID', type: 'website' } };

export default async function PinjolLegalPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const raw = (await searchParams).q;
  const q = typeof raw === 'string' ? raw.trim().slice(0, 120) : '';
  const data = await readPindarDirectory(q);
  const origin = getSiteOrigin();
  const url = `${origin}/pinjol-legal`;
  const schema = { '@context': 'https://schema.org', '@graph': [
    buildBreadcrumbSchema([[origin, 'Beranda'], [url, 'Pinjol Legal OJK']]),
    buildDatasetSchema({ origin, id: 'pindar-ojk', name: title, description, url, keywords: ['Pindar', 'OJK', 'LPBBTI'], dateModified: data?.items[0]?.verified_as_of }),
    buildFaqSchema(faqs),
  ] };

  return <div className="stack">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }} />
    <section className="hero">
      <p className="eyebrow">Direktori regulator · Otoritas Jasa Keuangan</p>
      <h1>{title}</h1>
      <p>Cocokkan nama penyelenggara, nomor izin, dan domain resmi sebelum membuka tautan atau memberikan data.</p>
      {data?.items[0] && <p>Posisi data: <time dateTime={data.items[0].verified_as_of}>{data.items[0].verified_as_of}</time> · <a className="text-link" href={data.items[0].source_reference}>Dokumen OJK</a></p>}
    </section>
    <section className="panel stack" aria-labelledby="directory-title">
      <h2 id="directory-title">Cari penyelenggara</h2>
      <form action="/pinjol-legal" method="get" className="stack">
        <label htmlFor="pindar-q">Nama merek, perusahaan, atau domain</label>
        <input id="pindar-q" type="search" name="q" defaultValue={q} maxLength={120} />
        <div><button className="btn" type="submit">Cari</button>{q && <> · <Link className="text-link" href="/pinjol-legal">Lihat semua</Link></>}</div>
      </form>
      {!data ? <p>Direktori sedang tidak tersedia. Periksa status langsung melalui <a className="text-link" href="https://www.ojk.go.id/">OJK</a>.</p> : data.total === 0 ? <p>Tidak ditemukan dalam snapshot ini. Ini bukan putusan ilegal.</p> : <>
        <p>{data.total} penyelenggara ditemukan.</p>
        <ul className="stack">
          {data.items.map((item) => <li key={item.id} className="panel">
            <h3>{item.name}</h3>
            <p>{item.legal_entity_name} · {item.entity_type}</p>
            <p>Izin: <code>{item.license_number}</code></p>
            <p>Domain resmi: {item.official_domains.length ? <code>{item.official_domains.join(', ')}</code> : 'Belum dicatat'}</p>
          </li>)}
        </ul>
      </>}
    </section>
    <section className="panel stack">
      <h2>Pertanyaan umum</h2>
      {faqs.map(({ question, answer }) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}
      <p><Link href="/check" className="text-link">Periksa tautan</Link> · <Link href="/pinjol-ilegal" className="text-link">Daftar pinjol ilegal</Link> · <Link href="/radar" className="text-link">Radar Indonesia</Link></p>
    </section>
  </div>;
}