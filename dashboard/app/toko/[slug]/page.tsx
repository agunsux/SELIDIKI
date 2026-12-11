import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { readMerchant } from '@/lib/proxy';
import { disclaimer, riskNames, type Merchant } from '@/lib/contracts';
import { RiskNotice, stateClass } from '@/components/risk';
import { ShareLink } from '@/components/share-link';

export const dynamic = 'force-dynamic';
export const maxDuration = 15;
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  return { title: 'Verifikasi Toko', description: 'Periksa identitas usaha dan kanal resminya melalui SELIDIKI.', alternates: { canonical: `/toko/${encodeURIComponent(slug)}` } };
}
const statusLabels: Record<string, string> = { VERIFIED: 'TERVERIFIKASI', CLEAN: 'TERVERIFIKASI', UNDER_REVIEW: 'SEDANG DITINJAU', REVOKED: 'DICABUT', EXPIRED: 'KEDALUWARSA', PENDING: 'MENUNGGU VERIFIKASI' };
const date = (value: string | null) => value && Number.isFinite(Date.parse(value)) ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'Asia/Jakarta' }).format(new Date(value)) : 'Tidak tercatat';
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const response = await readMerchant(slug);
  if (response.status === 404) notFound();
  if (!response.ok) return <section className="paper-card narrow stack"><h1>Toko belum dapat diperiksa.</h1><p>Layanan verifikasi sedang tidak tersedia. Coba lagi sebentar nanti.</p><a className="btn" href={`/toko/${slug}`}>Coba lagi</a></section>;
  const store = await response.json() as Merchant;
  return <article className="narrow"><header className="section-head"><p className="eyebrow">Identitas usaha / SELIDIKI</p><h1>{store.name}</h1><p>{store.category}{store.city ? ` · ${store.city}` : ''}</p></header>
    <section className={`paper-card stack result state ${stateClass(store.risk.label)}`}><div className="inline"><span className="pill">{statusLabels[store.status] || 'STATUS TIDAK TERSEDIA'}</span></div>
      {store.verified && <p>{store.officialChannels.phoneMasked && store.officialChannels.accountMasked ? 'Identitas usaha, nomor WhatsApp, dan rekening terverifikasi oleh SELIDIKI.' : 'Profil usaha terverifikasi oleh SELIDIKI.'} Belum ada laporan aktif tercatat per {date(store.dataFreshness)}.</p>}
      {store.notice && <p className="note">{store.notice}</p>}
      <div className="pair tagline"><div><h3>WhatsApp resmi</h3><p className="mono">{store.officialChannels.phoneMasked || 'Tidak tercatat'}</p></div><div><h3>Rekening resmi</h3><p className="mono">{store.officialChannels.accountMasked || 'Tidak tercatat'}</p></div></div>
      <p>Skor kanal resmi: <strong>{store.risk.score}/100 · {riskNames[store.risk.label]}</strong></p>
      <p>Laporan aktif tercatat: {store.activeReportCount ?? 'tidak tersedia'} · Diverifikasi: {date(store.verifiedAt)} · Berlaku sampai: {date(store.expiresAt)}</p>
      <p>Lencana memverifikasi identitas usaha dan kanal yang tercatat, bukan menjamin transaksi. {disclaimer}</p><RiskNotice /><ShareLink slug={store.slug} />
    </section></article>;
}