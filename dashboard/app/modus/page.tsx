import type { Metadata } from 'next';
import Link from 'next/link';
import { ModusTryButton } from '@/components/modus-try-button';

export const metadata: Metadata = {
  title: 'Pusat Edukasi Modus Penipuan Indonesia',
  description: 'Kenali 5 pola modus transaksi mencurigakan paling sering terjadi di Indonesia dan uji contoh pesannya langsung di SELIDIKI Check.',
  alternates: { canonical: '/modus' },
};

type ModusCase = {
  code: string;
  title: string;
  summary: string;
  redFlags: string[];
  safeSteps: string[];
  sampleText: string;
};

const modusList: ModusCase[] = [
  {
    code: '01 / LAMPIRAN APK',
    title: 'Undangan Nikah & Resi Kurir Berformat .APK',
    summary: 'Pengirim tidak dikenal mengirim file berekstensi .APK yang menyamar sebagai undangan pernikahan, foto resi paket, atau surat tilang untuk mengambil alih notifikasi SMS dan OTP.',
    redFlags: [
      'File yang dikirim berakhiran .apk meski ikon atau namanya menyerupai dokumen PDF atau foto.',
      'Pengirim mendesak agar aplikasi segera dipasang supaya detail paket atau acara bisa dibuka.',
      'Nomor pengirim tidak tercatat di kontak resmi keluarga maupun layanan kurir.',
    ],
    safeSteps: [
      'Jangan pernah memasang file .apk dari chat WhatsApp atau SMS.',
      'Cek resi paket langsung di aplikasi atau situs resmi ekspedisi menggunakan nomor resi teks.',
      'Jika terlanjur mengklik atau memasang, putuskan koneksi internet, hapus aplikasi, dan ganti PIN m-banking segera.',
    ],
    sampleText: 'Permisi kak, paket atas nama kakak tertahan di gudang. Silakan buka foto resi terlampir resi-paket.apk dan hubungi kurir +6281100000001 segera.',
  },
  {
    code: '02 / DP & TOLAK COD',
    title: 'Desakan DP FB Marketplace / OLX & Penolakan COD',
    summary: 'Iklan barang bekas dengan harga jauh di bawah pasar yang mengarahkan calon pembeli ke chat pribadi lalu mendesak transfer uang muka tanpa rekening bersama (escrow).',
    redFlags: [
      'Penjual mengklaim ada banyak antrean pembeli lain untuk menekan keputusan cepat.',
      'Menolak COD atau menolak transaksi lewat marketplace resmi meski lokasi diklaim dekat.',
      'Meminta DP atau tanda jadi ke rekening pribadi sebelum barang diperlihatkan.',
    ],
    safeSteps: [
      'Gunakan fitur pembayaran resmi marketplace atau rekening bersama (escrow) yang tepercaya.',
      'Untuk transaksi COD, bertemu di tempat umum yang ramai dan periksa fisik barang sebelum membayar.',
      'Cek nomor WhatsApp dan nomor rekening tujuan terlebih dahulu lewat SELIDIKI Check.',
    ],
    sampleText: 'Barang masih mulus kak, sudah banyak yang antre. Wajib DP dulu 50% sekarang biar saya simpan, tidak bisa COD. Transfer langsung ke BCA 0000000007.',
  },
  {
    code: '03 / PHISHING OTP',
    title: 'Phishing OTP & Layanan Pelanggan Bank / E-Wallet Palsu',
    summary: 'Pesan mengatasnamakan CS resmi bank atau dompet digital mengenai kenaikan tarif transfer, pemblokiran akun, atau pengembalian dana yang mengarahkan ke tautan palsu dan meminta kode OTP/PIN.',
    redFlags: [
      'Mengancam rekening akan diblokir atau terkena biaya bulanan otomatis dalam 1x24 jam.',
      'Menyertakan tautan singkat (bit.ly / domain tidak resmi) untuk formulir pembatalan.',
      'Meminta kode OTP, PIN m-banking, CVV kartu, atau aplikasi berbagi layar.',
    ],
    safeSteps: [
      'Bank dan penyedia e-wallet resmi tidak pernah meminta OTP, PIN, atau kata sandi Anda.',
      'Abaikan tautan dalam pesan; buka aplikasi resmi bank atau hubungi call center resmi secara mandiri.',
      'Aktifkan notifikasi transaksi dan jangan bagikan tangkapan layar SMS verifikasi kepada siapa pun.',
    ],
    sampleText: 'Info CS resmi bank: perubahan tarif transaksi berlaku hari ini. Klik link berikut https://tarif-demo.invalid/verifikasi dan sebutkan kode OTP agar akun Anda tidak diblokir.',
  },
  {
    code: '04 / HADIAH & INVESTASI',
    title: 'Klaim Hadiah, Lelang, & Investasi Cepat Tidak Wajar',
    summary: 'Tawaran pemenang undian, dana kaget, lelang barang bermerek, atau grup tugas/investasi dengan imbal hasil tetap harian yang mensyaratkan biaya admin atau top-up berulang.',
    redFlags: [
      'Menjanjikan keuntungan tetap harian tinggi tanpa risiko atau hadiah undian yang tidak pernah Anda ikuti.',
      'Meminta biaya pencairan, pajak pemenang, atau top-up tambahan agar saldo bisa ditarik.',
      'Menggunakan tenggat waktu singkat agar korban tidak sempat berdiskusi dengan orang lain.',
    ],
    safeSteps: [
      'Verifikasi legalitas penyelenggara investasi melalui kanal resmi OJK sebelum menyetor dana.',
      'Hadiah resmi tidak pernah mensyaratkan transfer biaya pencairan ke rekening pribadi.',
      'Tunda pembayaran dan periksa teks tawaran maupun nomor rekening tujuan di SELIDIKI Check.',
    ],
    sampleText: 'Selamat Anda terpilih sebagai pemenang undian hadiah uang tunai 25 juta! Klaim hadiah segera dalam 1x24 jam dengan biaya admin pencairan ke DANA 00000000009.',
  },
  {
    code: '05 / REKENING PENGUMPUL',
    title: 'Rekening Pengumpul & Perbedaan Nama Pemilik Rekening',
    summary: 'Transaksi diarahkan ke rekening atas nama perorangan yang tidak cocok dengan nama toko atau perusahaan, atau berganti-ganti rekening tujuan saat pembayaran.',
    redFlags: [
      'Nama pemilik rekening tidak sesuai dengan identitas toko/perusahaan tanpa penjelasan resmi.',
      'Penjual sering mengganti nomor rekening atau meminta transfer ke e-wallet pihak ketiga.',
      'Tidak memiliki kanal resmi yang konsisten atau menolak memberikan bukti identitas usaha.',
    ],
    safeSteps: [
      'Cocokkan nama penerima di layar konfirmasi transfer bank dengan nama usaha resmi penjual.',
      'Periksa profil Merchant Trust-Badge jika toko sudah terdaftar di SELIDIKI.',
      'Cek nomor rekening dan nomor WhatsApp penjual secara terpisah sebelum menekan tombol kirim.',
    ],
    sampleText: 'Halo kak, rekening toko lagi limit. Transfer langsung saja ke BRI 000000000000008 a/n staf gudang, wajib DP dulu biar resi langsung keluar. WA +6281100000008.',
  },
];

export default function ModusPage() {
  return (
    <div className="stack">
      <section className="hero">
        <p className="eyebrow">Pusat Edukasi · SELIDIKI Indonesia</p>
        <h1>Kenali Pola Modus Sebelum Transfer.</h1>
        <p>
          Pelajari 5 pola modus transaksi mencurigakan yang paling sering ditemukan di chat WhatsApp,
          marketplace, dan media sosial Indonesia. Uji contoh pesannya langsung di alat pemindai SELIDIKI.
        </p>
        <div className="form-actions" style={{ marginTop: '1.15rem' }}>
          <Link href="/check" className="btn accent">Buka Alat Pemeriksaan</Link>
          <Link href="/lapor" className="btn secondary" style={{ color: '#fffef7', borderColor: '#a6ca89' }}>Laporkan Indikasi Risiko</Link>
        </div>
      </section>

      <section className="modus-grid" aria-label="Daftar 5 modus transaksi mencurigakan">
        {modusList.map((item) => (
          <article key={item.code} className="paper-card stack">
            <div>
              <p className="eyebrow">{item.code}</p>
              <h2 style={{ fontSize: '1.45rem', marginTop: '.35rem' }}>{item.title}</h2>
              <p className="muted" style={{ marginTop: '.4rem' }}>{item.summary}</p>
            </div>

            <div className="divider stack">
              <h3>Tanda Bahaya</h3>
              <ul className="modus-list">
                {item.redFlags.map((flag) => <li key={flag}>{flag}</li>)}
              </ul>
            </div>

            <div className="divider stack">
              <h3>Langkah Verifikasi Aman</h3>
              <ul className="modus-list">
                {item.safeSteps.map((step) => <li key={step}>{step}</li>)}
              </ul>
            </div>

            <div className="divider stack">
              <p className="note" style={{ fontSize: '.85rem' }}>
                <strong>Contoh pesan sintetis:</strong> “{item.sampleText}”
              </p>
              <div>
                <ModusTryButton sampleText={item.sampleText} />
              </div>
            </div>
          </article>
        ))}
      </section>

      <section className="note">
        <p>
          <strong>Catatan transparansi:</strong> Seluruh contoh di atas adalah skenario edukasi sintetis.
          Hasil pemeriksaan SELIDIKI adalah indikasi risiko berjenjang berdasarkan pola teks dan data laporan terverifikasi,
          bukan keputusan hukum atau jaminan transaksi. Jika terdapat kekeliruan catatan, gunakan{' '}
          <Link href="/sanggah" className="text-link">halaman sanggahan</Link>.
        </p>
      </section>
    </div>
  );
}
