import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Kebijakan Privasi (UU PDP)',
  description: 'Kebijakan privasi SELIDIKI sesuai UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi: SQLite WAL lokal, hash HMAC-SHA256, suara browser id-ID, dan nol media mentah ke AI pihak ketiga.',
  alternates: { canonical: '/privacy' },
};

export default function PrivacyPage() {
  return (
    <article className="narrow">
      <header className="section-head">
        <p className="eyebrow">Kepatuhan UU No. 27 Tahun 2022 (UU PDP)</p>
        <h1>Kebijakan Privasi SELIDIKI</h1>
        <p>
          SELIDIKI menerapkan prinsip pemrosesan data terbatas, spesifik, transparan, dan terukur sesuai Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP).
        </p>
      </header>

      <div className="paper-card prose">
        <h2>1. Minimisasi Data &amp; Tanpa Akses Kontak</h2>
        <p>
          Kami hanya memproses nomor telepon, nomor rekening/e-wallet, atau cuplikan teks yang Anda masukkan secara sadar untuk pemeriksaan risiko. SELIDIKI tidak meminta akses buku kontak, kotak masuk SMS, galeri foto, maupun riwayat panggilan Anda.
        </p>

        <h2>2. Indeks HMAC-SHA256 &amp; Penyimpanan Lokal SQLite (WAL)</h2>
        <p>
          Nomor telepon, nomor rekening, ID pengirim bot, alamat email daftar tunggu, dan penghitung kuota harian tidak disimpan sebagai teks mentah publik — seluruh kunci pencocokan dihitung menggunakan hash satu arah <code>HMAC-SHA256</code> dengan kunci rahasia server dan disimpan pada basis data lokal <code>SQLite (WAL)</code> dengan izin akses berkas ketat. Tampilan ke pengguna selalu disamarkan (contoh: <code>+62812****7890</code>, <code>BCA ****7890</code>).
        </p>

        <h2>3. Fitur Suara Browser (Web Speech API id-ID)</h2>
        <p>
          Fitur tombol mikrofon pada Web PWA SELIDIKI menggunakan <strong>Web Speech API (id-ID)</strong> bawaan browser perangkat Anda untuk mengubah ucapan menjadi teks di sisi klien. Audio mentah tidak diunggah ke server SELIDIKI dan tidak dikirim ke layanan AI eksternal oleh SELIDIKI. Hanya teks hasil transkrip yang telah Anda lihat dan sanitasi yang dikirim ke mesin aturan lokal kami.
        </p>

        <h2>4. Nol Media Mentah &amp; PII ke Gemini Free Tier</h2>
        <p>
          Pada rilis Public Beta Rp 0, SELIDIKI menjalankan analisis teks, tautan, nomor, dan rekening <strong>100% menggunakan mesin aturan lokal dan basis data SQLite</strong>. Kami tidak mengirim pesan mentah, audio/voice note, screenshot, maupun data pribadi (PII) pengguna ke Gemini Free Tier atau layanan AI gratis pihak ketiga. Pada Bot WhatsApp &amp; Telegram, voice note atau gambar tidak diproses ke AI eksternal dan akan dijawab secara sopan dengan panduan pemeriksaan teks/Web PWA.
        </p>

        <h2>5. Moderasi, Status Netral &amp; Hak Sanggahan</h2>
        <p>Pesan yang Anda kirim lewat WhatsApp melewati infrastruktur Meta. SELIDIKI hanya memakai nomor pengirim untuk mengirim balasan lewat WhatsApp; pesan dan nomor mentah tidak disimpan di basis data atau log bot. Perintah <code>LAPOR</code> menyimpan hash entitas dan kategori modus, bukan narasi pesan Anda.</p>
        <p>
          Laporan komunitas maupun data sinkronisasi otomatis masuk dengan status awal <code>PENDING</code> (antrean moderasi) dan tidak serta-merta dianggap sebagai putusan hukum. Entitas tanpa laporan terverifikasi selalu ditampilkan dengan status netral <em>&ldquo;Belum ada laporan tercatat — tetap waspada&rdquo;</em> — bukan jaminan keamanan mutlak.
        </p>

        <h2>6. Hak Subjek Data (Akses, Koreksi, Sanggahan &amp; Penghapusan)</h2>
        <p>
          Sesuai hak subjek data dalam UU PDP, Anda berhak mengajukan akses informasi, klarifikasi, koreksi catatan, atau penghapusan data yang keliru melalui halaman{' '}
          <Link className="text-link" href="/sanggah">Ajukan Sanggahan / Koreksi</Link>. Untuk menghapus akun, buka <Link className="text-link" href="/hapus-akun">Hapus Akun SELIDIKI</Link>. Jangan pernah menyertakan kode OTP, PIN, CVV, atau kata sandi dalam laporan atau sanggahan.
        </p>
      </div>
    </article>
  );
}
