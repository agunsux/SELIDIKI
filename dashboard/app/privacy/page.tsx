import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Kebijakan Privasi (UU PDP) & Aplikasi Android',
  description:
    'Kebijakan privasi SELIDIKI sesuai UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi, mencakup web PWA dan aplikasi Android id.selidiki.app (v1.10): pemindaian notifikasi 100% lokal, dikte on-device, dan penghapusan akun.',
  alternates: { canonical: '/privacy' },
};

export default function PrivacyPage() {
  return (
    <article className="narrow">
      <header className="section-head">
        <p className="eyebrow">Kepatuhan UU No. 27 Tahun 2022 (UU PDP) · Terakhir diperbarui: 22 Desember 2026</p>
        <h1>Kebijakan Privasi SELIDIKI</h1>
        <p>
          SELIDIKI menerapkan prinsip pemrosesan data terbatas, spesifik, transparan, dan terukur sesuai Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP) untuk layanan web, bot, maupun aplikasi Android <code>id.selidiki.app</code>.
        </p>
      </header>

      <div className="paper-card prose">
        <h2>1. Minimisasi Data &amp; Tanpa Akses Kontak</h2>
        <p>
          Kami hanya memproses nomor telepon, nomor rekening/e-wallet, atau cuplikan teks yang Anda masukkan secara sadar untuk pemeriksaan risiko. SELIDIKI tidak meminta akses buku kontak, kotak masuk SMS, log panggilan, galeri foto, layanan aksesibilitas, maupun tampilan overlay layar Anda.
        </p>

        <h2>2. Indeks HMAC-SHA256 &amp; Penyimpanan Lokal SQLite (WAL)</h2>
        <p>
          Nomor telepon, nomor rekening, ID pengirim bot, alamat email daftar tunggu, dan penghitung kuota harian tidak disimpan sebagai teks mentah publik — seluruh kunci pencocokan dihitung menggunakan hash satu arah <code>HMAC-SHA256</code> dengan kunci rahasia server dan disimpan pada basis data lokal <code>SQLite (WAL)</code> dengan izin akses berkas ketat. Tampilan ke pengguna selalu disamarkan (contoh: <code>+62812****7890</code>, <code>BCA ****7890</code>).
        </p>

        <h2>3. Fitur Suara Browser (Web Speech API id-ID)</h2>
        <p>
          Fitur tombol mikrofon pada Web PWA SELIDIKI menggunakan <strong>Web Speech API (id-ID)</strong> bawaan browser perangkat Anda untuk mengubah ucapan menjadi teks di sisi klien. Audio mentah tidak diunggah ke server SELIDIKI dan tidak dikirim ke layanan AI eksternal oleh SELIDIKI. Hanya teks hasil transkrip yang telah Anda lihat dan sanitasi yang dikirim ke mesin aturan lokal kami.
        </p>

        <h2>4. Nol Media Mentah &amp; PII ke AI Gratis Pihak Ketiga</h2>
        <p>
          Pada rilis Public Beta Rp 0, SELIDIKI menjalankan analisis teks, tautan, nomor, dan rekening <strong>100% menggunakan mesin aturan lokal dan basis data SQLite</strong>. Kami tidak mengirim pesan mentah, audio/voice note, screenshot, maupun data pribadi (PII) pengguna ke layanan AI gratis pihak ketiga. Pada Bot WhatsApp &amp; Telegram, voice note atau gambar tidak diproses ke AI eksternal dan akan dijawab dengan panduan pemeriksaan teks/Web PWA.
        </p>

        <h2>5. Moderasi, Status Netral &amp; Hak Sanggahan</h2>
        <p>
          Pesan yang Anda kirim lewat WhatsApp melewati infrastruktur Meta. SELIDIKI hanya memakai nomor pengirim untuk mengirim balasan lewat WhatsApp; pesan dan nomor mentah tidak disimpan di basis data atau log bot. Perintah <code>LAPOR</code> menyimpan hash entitas dan kategori modus, bukan narasi pesan Anda.
        </p>
        <p>
          Laporan komunitas maupun data sinkronisasi otomatis masuk dengan status awal <code>PENDING</code> (antrean moderasi) dan tidak serta-merta dianggap sebagai putusan hukum. Entitas tanpa laporan terverifikasi selalu ditampilkan dengan status netral <em>&ldquo;Belum Ada Informasi Cukup — Tetap Waspada&rdquo;</em> — bukan jaminan keamanan mutlak.
        </p>

        <h2>6. Hak Subjek Data (Akses, Koreksi, Sanggahan &amp; Penghapusan)</h2>
        <p>
          Sesuai hak subjek data dalam UU PDP, Anda berhak mengajukan akses informasi, klarifikasi, koreksi catatan, atau penghapusan data yang keliru melalui halaman{' '}
          <Link className="text-link" href="/sanggah">Ajukan Sanggahan / Koreksi</Link>. Riwayat cek lokal di aplikasi Android dapat dihapus kapan saja melalui menu <strong>Pusat Privasi</strong>. Akun email opsional dan data pribadi terkait dapat dihapus permanen melalui aplikasi (<strong>Pusat Privasi → Hapus Akun Permanen</strong>) atau halaman web publik{' '}
          <Link className="text-link" href="/hapus-akun">https://selidiki.id/hapus-akun</Link>. Laporan penipuan komunitas yang sudah di-hash satu arah (<code>HMAC-SHA256</code>) dilepas tautannya secara anonim. Jangan pernah menyertakan kode OTP, PIN, CVV, atau kata sandi dalam laporan atau sanggahan.
        </p>

        <h2>7. Aplikasi Android SELIDIKI (<code>id.selidiki.app</code>) — Izin Perangkat &amp; Perisai Notifikasi</h2>
        <p>
          Rilis Android v1.10 (<code>versionName 1.10.0</code>, <code>versionCode 4</code>) menggunakan izin minimal: tepat <strong>4 izin</strong> pada manifest rilis (<code>INTERNET</code>, <code>ACCESS_NETWORK_STATE</code>, <code>RECORD_AUDIO</code>, dan <code>POST_NOTIFICATIONS</code>) serta tepat <strong>1 layanan sistem</strong> (<code>SelidikiNotificationShieldService</code> dengan <code>BIND_NOTIFICATION_LISTENER_SERVICE</code>, <code>exported=false</code>). Aplikasi tidak meminta <code>READ_CONTACTS</code>, <code>READ_CALL_LOG</code>, <code>READ_SMS</code>, <code>RECEIVE_SMS</code>, <code>BIND_ACCESSIBILITY_SERVICE</code>, maupun <code>SYSTEM_ALERT_WINDOW</code>, dan seluruh komunikasi jaringan rilis hanya menggunakan HTTPS ke <code>https://selidiki.id</code> (<code>usesCleartextTraffic=false</code>).
        </p>
        <h3>a. Perisai Notifikasi (Opsional / Opt-In)</h3>
        <ul>
          <li>Mati secara default; hanya aktif setelah pengguna membaca modal pengungkapan jelas (<em>Prominent Disclosure</em> dengan pilihan <em>Nanti Saja</em> atau <em>Saya Mengerti, Lanjutkan</em>) dan mengaktifkan akses secara manual di Pengaturan Android.</li>
          <li>Memindai teks notifikasi dari aplikasi pesan terpilih (WhatsApp, WhatsApp Business, Telegram, dan aplikasi SMS bawaan) <strong>100% secara lokal di perangkat (<em>on-device</em>)</strong> menggunakan aturan lokal dan snapshot direktori offline (indikasi tautan phishing/kloning domain bank/e-wallet/OJK, permintaan OTP/PIN/CVV mendesak, nama entitas ilegal Satgas PASTI, dan indikasi nama file <code>.apk</code>) dengan deduplikasi 60 detik.</li>
          <li><strong>Isi pesan notifikasi, nama pengirim, dan riwayat percakapan tidak pernah dikirim, diunggah, atau disimpan di server SELIDIKI maupun dibagikan ke pihak ketiga.</strong> Mengetuk notifikasi peringatan hanya membuka detail indikator lokal dan tidak otomatis mengirim permintaan ke API eksternal.</li>
          <li><strong>Batasan teknis:</strong> fitur ini hanya membaca pratinjau notifikasi yang tersedia di sistem Android. Pesan pada chat yang sedang terbuka, pratinjau notifikasi yang disembunyikan pengguna, notifikasi sensitif/OTP yang diredaksi otomatis oleh Android 15+, atau saat layanan latar dibatasi oleh penghemat baterai (misalnya pada Xiaomi, Oppo, Vivo, atau Samsung) tidak dapat dipindai.</li>
        </ul>
        <h3>b. Cek Cepat (<code>ACTION_SEND</code>, <code>ACTION_PROCESS_TEXT</code>, &amp; Smart Clipboard)</h3>
        <ul>
          <li>Teks, tautan, nomor HP, atau nomor rekening hanya dikirim melalui HTTPS terenkripsi ke <code>https://selidiki.id</code> ketika pengguna secara sadar memilih <em>Bagikan → SELIDIKI</em> (<code>ACTION_SEND</code>), memilih <em>Cek di SELIDIKI</em> saat menyorot teks di aplikasi yang mendukung seleksi teks (<code>ACTION_PROCESS_TEXT</code>), atau mengetuk tombol periksa di aplikasi.</li>
          <li>Pemeriksaan format clipboard (<em>Smart Clipboard</em>) hanya berjalan di <em>foreground</em> saat aplikasi dibuka dan <strong>selalu menunggu ketukan pengguna</strong> sebelum mengirimkan data untuk dicek.</li>
        </ul>
        <h3>c. Dikte Suara (<code>RECORD_AUDIO</code>, Opsional)</h3>
        <p>
          Izin mikrofon hanya diminta ketika pengguna mengetuk ikon mikrofon di dalam aplikasi. Implementasi Android menggunakan <code>SpeechRecognizer.createOnDeviceSpeechRecognizer</code> bawaan perangkat (Android 12+ / API 31+, bahasa <code>id-ID</code>, <code>EXTRA_PREFER_OFFLINE=true</code>) tanpa fallback ke pengenal suara jaringan di kode aplikasi.
        </p>
        <p>
          Dikte suara menggunakan layanan pengenal suara on-device bawaan perangkat Android Anda (Android 12+). SELIDIKI tidak mengunggah, merekam permanen, atau menyimpan rekaman audio ke server SELIDIKI.
        </p>

        <h2>8. English Summary for Google Play Review</h2>
        <p>
          This summary describes the exact runtime behavior of the Android release <strong>SELIDIKI (<code>id.selidiki.app</code>, v1.10.0, versionCode 4)</strong>:
        </p>
        <ul>
          <li><strong>Minimal Manifest Permissions (4 total):</strong> <code>INTERNET</code>, <code>ACCESS_NETWORK_STATE</code>, <code>RECORD_AUDIO</code>, and <code>POST_NOTIFICATIONS</code>. No restricted permissions are requested (no <code>READ_CONTACTS</code>, <code>READ_CALL_LOG</code>, <code>READ_SMS</code>, <code>RECEIVE_SMS</code>, <code>BIND_ACCESSIBILITY_SERVICE</code>, or <code>SYSTEM_ALERT_WINDOW</code>). Release traffic uses HTTPS exclusively to <code>https://selidiki.id</code> (<code>usesCleartextTraffic=false</code>).</li>
          <li><strong>Optional Notification Listener (<code>NotificationListenerService</code>):</strong> Registered as <code>SelidikiNotificationShieldService</code> (<code>exported=false</code>, <code>BIND_NOTIFICATION_LISTENER_SERVICE</code>). Disabled by default and strictly opt-in behind an in-app <em>Prominent Disclosure</em> dialog (<em>Nanti Saja</em> / <em>Saya Mengerti, Lanjutkan</em>) before opening Android Notification Access settings. Incoming notification previews from selected messaging apps (WhatsApp, WhatsApp Business, Telegram, default SMS) are scanned <strong>100% on-device</strong> with 60-second deduplication for four local risk patterns (phishing/cloned bank/e-wallet/OJK domains, urgent OTP/PIN/CVV requests, offline Satgas PASTI illegal entity names, and <code>.apk</code> filenames). Notification content, senders, and chat history are <strong>never uploaded, stored on SELIDIKI servers, or shared with third parties</strong>. Tapping an alert opens local indicator details only without triggering automatic external API lookups. Limitations (open chats, hidden previews, Android 15+ OTP/sensitive redaction, and OEM battery optimization) are disclosed transparently in-app.</li>
          <li><strong>User-Initiated Quick Check (<code>ACTION_SEND</code>, <code>ACTION_PROCESS_TEXT</code>, &amp; Foreground Clipboard):</strong> Data is transmitted over HTTPS to <code>https://selidiki.id</code> only when the user explicitly shares text via the Android Share Sheet (<code>ACTION_SEND</code>), selects <em>Cek di SELIDIKI</em> from the text-selection menu where supported (<code>ACTION_PROCESS_TEXT</code>), or taps the check button. Clipboard format detection runs solely in the foreground while the app is open and always waits for an explicit user tap before checking.</li>
          <li><strong>Optional Voice Dictation (<code>RECORD_AUDIO</code>):</strong> Requested only when tapping the microphone icon. Uses Android&rsquo;s built-in on-device recognizer (<code>SpeechRecognizer.createOnDeviceSpeechRecognizer</code>, Android 12+/API 31+, <code>id-ID</code>, <code>EXTRA_PREFER_OFFLINE=true</code>) with no network-recognizer fallback in app code. SELIDIKI does not upload, permanently record, or store audio on SELIDIKI servers.</li>
          <li><strong>Account &amp; Data Deletion:</strong> Local check history can be cleared anytime inside the app (<em>Pusat Privasi</em>). Optional email accounts and associated personal data can be permanently deleted in-app (<em>Pusat Privasi → Hapus Akun Permanen</em>) or publicly on the web without reinstalling the app at{' '}
            <Link className="text-link" href="/hapus-akun">https://selidiki.id/hapus-akun</Link>. Existing community fraud indicators stored as one-way <code>HMAC-SHA256</code> hashes are anonymized and unlinked from the deleted account.</li>
        </ul>
      </div>
    </article>
  );
}
