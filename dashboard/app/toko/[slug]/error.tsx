'use client';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <section className="paper-card narrow stack"><h1>Toko belum dapat diperiksa.</h1><p>Layanan verifikasi sedang tidak tersedia. Coba lagi sebentar nanti.</p><div><button className="btn" onClick={reset}>Coba lagi</button></div></section>;
}