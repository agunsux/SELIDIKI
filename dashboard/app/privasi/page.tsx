import type { Metadata } from 'next';
import Link from 'next/link';
export const metadata: Metadata = { title: 'Kebijakan Privasi' };
export default function Page() {
  return <article className="narrow"><header className="section-head"><p className="eyebrow">Cara kami menangani data</p><h1>Kebijakan Privasi</h1><p>Praktik pemrosesan data dan cara menggunakan hak Anda sesuai UU Perlindungan Data Pribadi.</p></header>
    <div className="paper-card prose">
      <h2>Data minimum</h2><p>Kami memproses nomor atau rekening yang Anda masukkan untuk melakukan pemeriksaan. Hasil menampilkan nomor yang disamarkan. SELIDIKI tidak meminta akses ke daftar kontak, kotak masuk SMS, atau riwayat panggilan. Pemindaian hanya memeriksa teks yang Anda tempel.</p>
      <h2>Indeks pemeriksaan</h2><p>Nomor dinormalisasi dan dicocokkan melalui indeks HMAC dengan kunci rahasia di server. Nomor tidak dimasukkan ke tautan isian. Referensi bukti dan keterangan laporan dapat ditinjau oleh moderator; jangan menyertakan OTP, PIN, atau data pihak lain yang tidak diperlukan. Jika validasi rekening aktif, kode bank dan nomor rekening dapat dikirim ke penyedia validasi untuk mencocokkan nama.</p>
      <h2>Moderasi sebelum penilaian</h2><p>Laporan komunitas masuk antrean tinjauan dan tidak menambah skor sebelum disetujui. Skor adalah indikasi, bukan putusan atau jaminan keamanan.</p>
      <h2>Koreksi dan penghapusan</h2><p>Jika catatan tidak tepat atau Anda ingin meminta penghapusan data, pilih <Link className="text-link" href="/sanggah">Ajukan Sanggahan / Koreksi</Link>. Jelaskan kaitan dengan data dan alasan permintaan agar moderator dapat meninjaunya.</p>
    </div></article>;
}