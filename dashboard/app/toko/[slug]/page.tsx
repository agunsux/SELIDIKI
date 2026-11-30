import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { readMerchant } from '@/lib/proxy';
import { disclaimer, riskNames, type Merchant } from '@/lib/contracts';
import { RiskNotice, stateClass } from '@/components/risk';
import { ShareLink } from '@/components/share-link';

export const dynamic = 'force-dynamic';
export const maxDuration = 15;
export const metadata: Metadata = { title: 'Verifikasi Toko', description: 'Periksa identitas usaha dan kanal pembayaran resminya melalui SELIDIKI.' };
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const response = await readMerchant(slug);
  if (response.status === 404) notFound();
  if (!response.ok) return <section className="paper-card narrow stack"><h1>Toko belum dapat diperiksa.</h1><p>Layanan verifikasi sedang tidak tersedia. Coba lagi sebentar nanti.</p><a className="btn" href={`/toko/${slug}`}>Coba lagi</a></section>;
  const store = await response.json() as Merchant;
  return <article className="narrow"><header className="section-head"><p className="eyebrow">Identitas usaha / SELIDIKI</p><h1>{store.name}</h1><p>{store.category}{store.city ? ` · ${store.city}` : ''}</p></header>
    <section className={`paper-card stack result state ${stateClass(store.risk.label)}`}><div className="inline">{store.verified && <span className="pill">✓ Usaha terverifikasi</span>}<span className="pill">{store.status === 'CLEAN' ? 'Tidak ada indikasi pada kanal resmi' : 'Kanal resmi perlu ditinjau'}</span></div>
      <div className="pair tagline"><div><h3>WhatsApp resmi</h3><p className="mono">{store.officialChannels.phoneMasked || 'Tidak tercatat'}</p></div><div><h3>Rekening resmi</h3><p className="mono">{store.officialChannels.accountMasked || 'Tidak tercatat'}</p></div></div>
      <p>Skor kanal resmi: <strong>{store.risk.score}/100 · {riskNames[store.risk.label]}</strong></p>
      <p>Lencana memverifikasi identitas usaha dan kanal yang tercatat, bukan menjamin transaksi. {disclaimer}</p><RiskNotice /><ShareLink slug={store.slug} />
    </section></article>;
}