import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Syarat & Ketentuan', alternates: { canonical: '/syarat' } };

export default function Page() {
  return <article className="narrow"><header className="section-head"><p className="eyebrow">Ketentuan layanan</p><h1>Syarat &amp; Ketentuan</h1><p>Ketentuan ini berlaku untuk pemeriksaan, laporan komunitas, profil toko, dan akses Beta SELIDIKI.</p></header>
    <div className="paper-card prose">
      <h2>Hasil adalah indikasi</h2><p>Skor, peringatan lonjakan, dan keyakinan komunitas mencerminkan data yang tersedia saat diperiksa. Tidak adanya laporan bukan bukti bahwa transaksi aman. SELIDIKI tidak memproses pembayaran dan hasil pemeriksaan tidak menggantikan konfirmasi dari bank atau penyedia pembayaran.</p>
      <h2>Penggunaan yang bertanggung jawab</h2><p>Kirim informasi yang relevan dan yang berhak Anda bagikan. Jangan kirim OTP, PIN, kata sandi, atau data pribadi yang tidak diperlukan. Jangan kirim laporan palsu, melecehkan pihak lain, atau menyalahgunakan akses layanan. Laporan ditinjau sebelum dihitung sebagai laporan terverifikasi dan dapat dikoreksi melalui <Link className="text-link" href="/sanggah">jalur sanggahan</Link>.</p>
      <h2>Lencana toko dan akses Beta</h2><p>Lencana membantu mengidentifikasi kanal yang tercatat; lencana tidak menjamin kualitas penjual atau hasil transaksi. Masuk daftar tunggu tidak menjamin undangan atau tanggal akses. Integrasi mitra dapat tunduk pada perjanjian terpisah.</p>
      <h2>Privasi dan hak Anda</h2><p>Baca <Link className="text-link" href="/privasi">Kebijakan Privasi</Link> untuk mengetahui jenis data yang diproses dan cara mengajukan permintaan. Ketentuan ini tidak mengurangi hak Anda berdasarkan hukum yang berlaku.</p>
    </div>
  </article>;
}