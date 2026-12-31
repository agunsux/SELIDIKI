import type { Metadata } from 'next';
import Link from 'next/link';
import { readPublicConfig } from '@/lib/proxy';
import type { SupportConfig } from '@/lib/contracts';
import { SupportTipBanner } from '@/components/support-tip-banner';
import { WaitlistForm } from '@/components/waitlist-form';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Harga & Verifikasi Penjual', description: 'Pemeriksaan gratis, verifikasi identitas penjual, dan program pilot SELIDIKI.', alternates: { canonical: '/pricing' } };

export default async function PricingPage() {
  const response = await readPublicConfig();
  const support = response.ok ? (await response.json() as { support: SupportConfig }).support : undefined;
  return <div className="stack">
    <header className="section-head"><p className="eyebrow">Layanan SELIDIKI</p><h1>Cek tetap gratis. Verifikasi usaha bila diperlukan.</h1><p>Pilih layanan sesuai kebutuhan Anda. Lencana verifikasi bukan jaminan transaksi.</p></header>
    <section className="tier-grid" aria-label="Paket SELIDIKI">
      <article className="paper-card stack"><p className="eyebrow">01 · Individu</p><h2>Pemeriksaan Gratis</h2><p className="tier-price">Rp 0</p><p>Cek nomor, rekening, tautan, dan modus chat. Tersedia di Web, Bot WhatsApp, dan Android.</p><Link className="btn accent" href="/check">Mulai cek</Link></article>
      <article className="paper-card stack"><p className="eyebrow">02 · Penjual</p><h2>Verified Seller Badge</h2><p className="tier-price">Pilot Gratis Rp 0</p><p>Halaman verifikasi <code>/v/[slug]</code> lengkap dengan QR Code, nomor &amp; rekening tersamar, serta tautan sanggah.</p><Link className="btn accent" href="/verifikasi-penjual">Ajukan pilot gratis</Link><Link href="/verify">Lihat opsi usaha</Link></article>
      <article className="paper-card stack"><p className="eyebrow">03 · Keluarga</p><h2>SELIDIKI Keluarga (Uji Minat Pre-Order)</h2><p className="tier-price">Daftar Minat</p><p>Perlindungan HP orang tua dengan persetujuan eksplisit: mengirim notifikasi jenis ancaman ke keluarga <strong>tanpa pernah mengirim isi chat</strong>.</p><a className="btn accent" href="#waitlist">Ikut Uji Minat</a></article>
      <article className="paper-card stack"><p className="eyebrow">04 · Kemitraan</p><h2>API &amp; Kemitraan B2B</h2><p className="tier-price">Program Pilot</p><p>Untuk rekber, jastip, koperasi, dan fintech yang perlu pemeriksaan risiko terintegrasi.</p><a className="btn secondary" href="#waitlist">Daftar minat</a><Link href="/developers">Lihat portal API</Link></article>
    </section>
    <SupportTipBanner support={support} />
    <section id="waitlist" className="narrow"><WaitlistForm defaultPlan="keluarga_tahunan" /></section>
  </div>;
}