import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Contoh Merchant Trust-Badge', robots: { index: false, follow: true } };

export default function Page() {
  return <article className="narrow"><header className="section-head"><p className="eyebrow">Ilustrasi · bukan profil usaha nyata</p><h1>Contoh Merchant Trust-Badge</h1><p>Lihat informasi yang dapat diperiksa pembeli pada profil toko. Data di bawah ini fiktif dan tidak dapat digunakan untuk bertransaksi.</p></header>
    <section className="paper-card stack"><div><p className="eyebrow">Profil contoh</p><h2>Kedai Contoh</h2><p>Kedai kopi · Bandung</p></div><p><span className="pill">✓ Contoh lencana verifikasi</span></p>
      <div className="pair"><div><h3>WhatsApp resmi</h3><p>+62812••••4321</p></div><div><h3>Rekening resmi</h3><p>BCA ••••0000</p></div></div>
      <p>Lencana membantu mencocokkan identitas dan kanal yang tercatat, bukan menjamin transaksi. Periksa kembali detail pembayaran melalui kanal resmi toko.</p><Link href="/check" className="text-link">Buka alat pemeriksaan ↗</Link><Link href="/verify" className="btn secondary">Ajukan verifikasi usaha</Link>
    </section>
  </article>;
}