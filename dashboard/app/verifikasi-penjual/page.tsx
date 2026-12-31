import type { Metadata } from 'next';
import Link from 'next/link';
import { VerifiedSellerApplyForm } from '@/components/verified-seller-apply-form';

export const metadata: Metadata = {
  title: 'Verifikasi Penjual Pilot (Gratis) — SELIDIKI',
  description:
    'Program pilot Verified Seller Badge SELIDIKI gratis untuk UMKM, jastip, dan penjual online non-rekber. Tanpa unggah KTP, kontak & rekening tersamar sesuai UU PDP.',
  alternates: { canonical: '/verifikasi-penjual' },
};

export default function VerifikasiPenjualPage() {
  return (
    <main className="narrow stack">
      <header className="section-head">
        <p className="eyebrow">Verified Seller Badge · Pilot Rp 0</p>
        <h1>Bangun Kepercayaan Pembeli Tanpa Rekber</h1>
        <p>
          Cocok untuk penjual online di FB Marketplace, Instagram, jastip, gadget, otomotif, dan UMKM. Dapatkan halaman verifikasi resmi <code>selidiki.id/v/[slug]</code> lengkap dengan QR Code siap pasang di bio atau chat WhatsApp.
        </p>
      </header>

      <section className="pair" aria-label="Manfaat Verified Seller Badge">
        <article className="paper-card stack">
          <p className="eyebrow">Privasi Aman UU PDP</p>
          <h2 style={{ fontSize: '1.1rem' }}>Tanpa Unggah KTP / NIK</h2>
          <p className="muted text-sm">
            Halaman publik hanya menampilkan nomor HP dan rekening tersamar. Nilai asli di-hash dengan keyed HMAC-SHA256.
          </p>
        </article>
        <article className="paper-card stack">
          <p className="eyebrow">Siap Bagikan</p>
          <h2 style={{ fontSize: '1.1rem' }}>QR Code &amp; Tautan Publik</h2>
          <p className="muted text-sm">
            QR Code dibuat 100% lokal tanpa layanan pihak ketiga. Pembeli juga bisa langsung melapor anomali atau mengajukan sanggahan.
          </p>
        </article>
      </section>

      <VerifiedSellerApplyForm />

      <p className="muted text-sm">
        Sudah memiliki profil verifikasi? Cek lewat <Link href="/check?mode=pretransfer" className="text-link">Cek Pra-Transfer</Link> atau lihat <Link href="/toko/contoh" className="text-link">contoh profil toko</Link>.
      </p>
    </main>
  );
}
