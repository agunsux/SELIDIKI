# SELIDIKI — Google Play Closed Testing

**Jangan unggah bundle bertanda tangan debug.** ID default `id.selidiki.app`, versi `1.9.1` / `2`, target API 36. Periksa draft dan histori paket di Play Console. Jika listing menggunakan `id.selidiki.selidiki`, set `$env:ORG_GRADLE_PROJECT_selidikiLegacyPackage = 'true'` sebelum build, gunakan upload key yang terdaftar, dan pastikan versionCode melampaui semua unggahan terdahulu.

## Listing Bahasa Indonesia

- **Judul:** SELIDIKI: Cek Risiko Digital
- **Deskripsi singkat:** Cek tautan, rekening, dan modus penipuan. Lihat direktori resmi OJK/BI.
- **Deskripsi lengkap:** Periksa tautan, nomor telepon, rekening, nama entitas, atau teks mencurigakan tanpa wajib masuk. Lihat alasan di balik skor, sumber indikasi, dan peringatan domain yang menyerupai merek. Telusuri snapshot Pindar dan pedagang aset digital OJK, peserta BI-FAST, serta penindakan Satgas PASTI. Direktori tersedia offline setelah sinkronisasi. Bagikan teks dari aplikasi pesan ke SELIDIKI untuk memulai pengecekan. Pencocokan data bukan jaminan keamanan atau putusan hukum. SELIDIKI bukan layanan OJK, BI, atau Bappebti.
- **Privasi:** `https://selidiki.id/privacy`. Tinjau kebijakan agar spesifik untuk Android.

## Data Safety — draf untuk dikonfirmasi pemilik

| Data | Perilaku build |
| --- | --- |
| Nama, email, sesi | Akun opsional. Nama dan email dikirim ke SELIDIKI; kata sandi dikirim saat masuk/daftar. Token disimpan via penyimpanan aman Android, bukan preferensi. |
| Kueri pengguna | Cek online dapat mengirim URL, nomor, rekening, atau pesan. Share Sheet ke SELIDIKI memicu cek. Verifikasi log dan retensi server sebelum menyatakan pemrosesan sesaat. |
| Laporan | Target, kronologi, kategori dan referensi bukti dikirim untuk moderasi dengan sesi akun email. Status awal PENDING; skor tidak berubah sebelum persetujuan. |
| Mikrofon | Opsional saat memilih dikte; Android 12+ dengan pengenal on-device Bahasa Indonesia. Tidak ada fallback pengenal cloud atau pengiriman audio oleh aplikasi. |
| Riwayat lokal | Maks. 80 ringkasan tanpa chat, URL, atau nomor utuh. Dapat dicari, dihapus dan dinonaktifkan. Tidak menghapus akun. |
| Lainnya | Tidak ada Firebase, SDK iklan, akses kontak/SMS/lokasi, atau upload foto. Berbagi kartu memakai sistem Android. Koneksi aplikasi produksi HTTPS. Konfirmasi pengumpulan, pembagian dan retensi sisi server sebelum mengirim deklarasi. |

**Account Deletion URL (Play Console → App content → Data safety):** `https://selidiki.id/hapus-akun`. Alternatif dalam aplikasi: **Pusat Privasi → Hapus Akun Permanen**. Uji keduanya terhadap produksi dan konfirmasi praktik retensi sebelum mengirim formulir.

## Signing dan unggah
1. Jalankan dari Windows PowerShell 5.1, tanpa hak administrator. Skrip mendeteksi Flutter, JDK, dan Android SDK lokal; siapkan dependensi Flutter/Gradle dan Android SDK (termasuk Build-Tools) terlebih dahulu.
   ```powershell
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File 'C:\Users\RYZEN\.antigravity-ide\SELIDIKI\mobile\scripts\sign-release-local.ps1'
   ```
   Skrip memakai `C:\Users\RYZEN\selidiki-keys\selidiki-upload.jks` dan alias `selidiki-upload`. Jika upload key sudah terdaftar, pulihkan kunci tersebut dan pastikan `android/key.properties` mengarah padanya; **jangan buat kunci pengganti**. Skrip meminta password secara tersembunyi dan hanya menimpa `key.properties` setelah persetujuan untuk membuat kunci baru. File ini tetap berisi password untuk Gradle; jangan bagikan, cetak, atau commit file tersebut. Jika toolchain pindah, gunakan parameter `-FlutterPath`, `-KeytoolPath`, atau `-AndroidSdkPath`.
2. Skrip menghasilkan AAB dan APK, menolak sertifikat debug, mencocokkan fingerprint keduanya dengan keystore, dan menampilkan ukuran file. Cocokkan SHA-1/SHA-256 dengan sertifikat **upload key** di Play Console (bukan app signing key), periksa kompatibilitas 16 KB, dan lakukan tes perangkat nyata. Cadangkan `.jks` ke penyimpanan pribadi terenkripsi dan simpan password secara terpisah. Jangan commit keystore.
3. Lengkapi App content/Data Safety, listing dan Play App Signing. Unggah ke **Testing → Closed testing**, tambahkan tester, publikasikan track dan bagikan link opt-in. Untuk akun personal yang dibuat setelah **13 November 2023**, akses produksi mensyaratkan minimal **12 tester terus opt-in selama 14 hari berturut-turut**; bukan syarat universal untuk membuat track.

Rujukan Play Console Help: target API (`11926878`), penghapusan akun (`13327111`), pengujian akun personal baru (`14151465`).