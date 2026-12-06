import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import { WaitlistForm } from '@/components/waitlist-form';

export const metadata: Metadata = {
  title: 'Harga & Public Beta Gratis',
  description: 'SELIDIKI Public Beta 100% gratis. Paket Pro & Verified UMKM segera hadir melalui daftar tunggu tanpa pembayaran.',
  alternates: { canonical: '/pricing' },
};

export default async function PricingPage() {
  await connection();
  const monetizationEnabled = process.env.MONETIZATION_ENABLED === 'true';

  return (
    <div className="stack">
      <header className="section-head">
        <p className="eyebrow">Public Beta Rp 0</p>
        <h1>Paket Pro &amp; Verified UMKM Coming Soon — 100% Gratis Selama Public Beta</h1>
        <p>
          {monetizationEnabled
            ? 'Mode komersial sedang diuji coba. Seluruh pengecekan dasar publik tetap tersedia gratis.'
            : 'Saat ini seluruh fitur pemeriksaan nomor, rekening, tautan, suara (id-ID), dan Radar Modus terbuka 100% gratis tanpa payment gateway atau kartu kredit.'}
        </p>
      </header>

      <section className="tier-grid" aria-label="Ringkasan paket SELIDIKI">
        <article className="paper-card stack">
          <div>
            <p className="eyebrow">Aktif Sekarang</p>
            <h2>Public Beta Gratis</h2>
            <p className="tier-price">Rp 0</p>
            <p className="muted">Untuk konsumen individu, pembeli marketplace, dan komunitas.</p>
          </div>
          <ul className="modus-list">
            <li>Cek nomor HP/WA, rekening bank, &amp; e-wallet (basis data SQLite lokal)</li>
            <li>Pindai pesan chat, tautan, dan input suara browser (<code>id-ID</code>)</li>
            <li>Akses Radar Modus anonim &amp; formulir laporan / sanggahan</li>
            <li>Batas kuota harian wajar demi menjaga layanan tetap cepat &amp; stabil</li>
          </ul>
          <Link className="btn accent" href="/check">Mulai Cek Gratis ↗</Link>
        </article>

        <article className="paper-card stack">
          <div>
            <p className="eyebrow">Coming Soon · Daftar Tunggu</p>
            <h2>Paket Pro &amp; Verified UMKM</h2>
            <p className="tier-price">Gratis Selama Beta</p>
            <p className="muted">Untuk toko online, UMKM, dan penjual jasa yang ingin transparansi kanal resmi.</p>
          </div>
          <ul className="modus-list">
            <li>Profil Verified UMKM dengan kanal pembayaran resmi tersamar</li>
            <li>Kuota pengecekan harian lebih besar untuk tim CS &amp; admin toko</li>
            <li>Notifikasi cepat jika nomor/rekening usaha dicatut dalam laporan</li>
            <li>Tanpa biaya selama periode Public Beta</li>
          </ul>
          <a className="btn secondary" href="#waitlist">Daftar Tunggu Gratis ↓</a>
        </article>

        <article className="paper-card stack">
          <div>
            <p className="eyebrow">Coming Soon · Pilot</p>
            <h2>Integrasi API B2B</h2>
            <p className="tier-price">Program Pilot</p>
            <p className="muted">Untuk koperasi, fintech, marketplace, dan tim anti-fraud.</p>
          </div>
          <ul className="modus-list">
            <li>Endpoint REST dengan kunci API khusus &amp; kuota terukur</li>
            <li>Respons skor terjelaskan (explainable risk breakdown)</li>
            <li>Spesifikasi OpenAPI publik siap uji coba</li>
            <li>Kepatuhan minimisasi data UU PDP No. 27/2022</li>
          </ul>
          <Link className="btn secondary" href="/developers">Lihat Portal API ↗</Link>
        </article>
      </section>

      <section id="waitlist" className="narrow">
        <WaitlistForm />
      </section>
    </div>
  );
}
