import type { Metadata } from 'next';
import Link from 'next/link';
export const metadata: Metadata = { title: 'Kebijakan Privasi', alternates: { canonical: '/privasi' } };
export default function Page() {
  return <article className="narrow"><header className="section-head"><p className="eyebrow">Cara kami menangani data</p><h1>Kebijakan Privasi</h1><p>Kami menerapkan prinsip pemrosesan terbatas, spesifik, dan transparan sebagaimana diatur dalam UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi.</p></header>
    <div className="paper-card prose">
      <h2>Data minimum</h2><p>Kami memproses nomor atau rekening yang Anda masukkan untuk melakukan pemeriksaan. Hasil menampilkan nomor yang disamarkan. SELIDIKI tidak meminta akses ke daftar kontak, kotak masuk SMS, atau riwayat panggilan. Pemindaian hanya memeriksa teks yang Anda tempel.</p>
      <h2>Indeks pemeriksaan</h2><p>Nomor dinormalisasi dan dicocokkan melalui indeks HMAC dengan kunci rahasia di server. Nomor tidak dimasukkan ke tautan isian. Referensi bukti dan keterangan laporan dapat ditinjau oleh moderator; jangan menyertakan OTP, PIN, atau data pihak lain yang tidak diperlukan. Jika validasi rekening aktif, kode bank dan nomor rekening dapat dikirim ke penyedia validasi untuk mencocokkan nama.</p>
      <h2>Moderasi sebelum penilaian</h2><p>Laporan komunitas masuk antrean tinjauan. Laporan yang belum disetujui tidak menambah komponen skor laporan terverifikasi, tetapi dapat berkontribusi pada sinyal lonjakan. Skor adalah indikasi, bukan putusan atau jaminan keamanan.</p>
      <h2>Permintaan demo dan Android Beta</h2><p>Formulir menyiapkan draf di aplikasi email Anda; situs tidak mengirim atau menyimpan isian formulir tersebut. Setelah Anda mengirim email, informasi kontak dan isi pesan digunakan untuk menanggapi permintaan atau mengabarkan ketersediaan Beta. Jangan sertakan data nasabah atau detail transaksi.</p>
      <h2>Akses, koreksi, dan penghapusan</h2><p>Untuk meminta akses, memperbaiki catatan, atau mengajukan penghapusan maupun pembatasan pemrosesan, gunakan <Link className="text-link" href="/sanggah">Ajukan Sanggahan / Koreksi</Link>. Sebutkan data yang dimaksud dan alasan permintaan tanpa mengirim kredensial. Untuk berhenti menerima kabar Beta, balas email dari tim SELIDIKI.</p>
    </div></article>;
}