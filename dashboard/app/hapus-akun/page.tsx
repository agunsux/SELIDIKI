import type { Metadata } from 'next';
import Link from 'next/link';
import { DeleteAccountForm } from './delete-account-form';

export const metadata: Metadata = {
  title: 'Hapus Akun SELIDIKI',
  description: 'Hapus akun dan cabut semua sesi SELIDIKI tanpa memasang ulang aplikasi.',
  alternates: { canonical: '/hapus-akun' },
};

export default function DeleteAccountPage() {
  return <article className="narrow stack">
    <header className="section-head">
      <p className="eyebrow">Pusat privasi / Kendali akun</p>
      <h1>Hapus akun SELIDIKI</h1>
      <p>Anda bisa menghapus akun di sini, sekalipun aplikasi sudah tidak terpasang. Tindakan ini tidak dapat dibatalkan.</p>
    </header>
    <div className="paper-card prose">
      <h2>Apa yang terjadi setelah penghapusan?</h2>
      <p>Email, nama, hash kata sandi, dan semua sesi akun dihapus dari basis data aktif. Akun keluar dari semua perangkat.</p>
      <p>Indikator komunitas, seperti hash HMAC-SHA256 nomor atau rekening, dapat tetap disimpan untuk pencegahan penipuan. Tautan ke pelapor, kronologi, referensi bukti, dan provinsi pada laporan akun dihapus.</p>
      <p>Di Android, buka <strong>Pusat Privasi → Hapus Akun Permanen</strong> untuk menghapus juga riwayat lokal perangkat itu. Formulir web tidak dapat menghapus riwayat di perangkat lain.</p>
      <Link className="text-link" href="/privacy">Baca kebijakan privasi</Link>
    </div>
    <DeleteAccountForm />
  </article>;
}