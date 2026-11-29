import Link from 'next/link';
export default function NotFound() {
  return <section className="paper-card narrow stack"><p className="eyebrow">404 / Verifikasi toko</p><h1>Toko tidak ditemukan.</h1><p>Periksa kembali tautan verifikasi atau minta tautan resmi dari toko.</p><Link href="/" className="text-link">Kembali ke beranda</Link></section>;
}