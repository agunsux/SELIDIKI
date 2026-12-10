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
1. Jika belum ada upload key terdaftar, buat satu kali; `keytool` meminta kata sandi secara interaktif. Untuk PKCS12, gunakan kata sandi penyimpanan yang sama sebagai `keyPassword`. Jika sudah terdaftar, jangan buat kunci pengganti.
   ```powershell
   Set-Location 'C:\Users\RYZEN\.antigravity-ide\SELIDIKI\mobile'
   New-Item -ItemType Directory -Force "$HOME\.android" | Out-Null
   $key = "$HOME/.android/selidiki-upload.jks"
   if (-not (Test-Path $key)) { keytool -genkeypair -storetype PKCS12 -keystore $key -alias selidiki-upload -keyalg RSA -keysize 2048 -validity 10000; if ($LASTEXITCODE) { throw 'keytool gagal' } }
   if (-not (Test-Path 'android/key.properties')) { Copy-Item 'android/key.properties.example' 'android/key.properties' }
   notepad 'android/key.properties' # Isi storeFile (pakai /), storePassword, keyAlias, keyPassword; simpan dan tutup.
   if ((Get-Content 'android/key.properties' -Raw) -notmatch '(?m)^storePassword\s*=\s*\S') { throw 'Isi key.properties terlebih dahulu' }
   flutter build appbundle --release --dart-define=API_BASE_URL=https://selidiki.id
   if ($LASTEXITCODE) { throw 'Build gagal' }
   keytool -printcert -jarfile 'build/app/outputs/bundle/release/app-release.aab'
   ```
2. Cocokkan sertifikat AAB dengan upload key di Play Console, periksa kompatibilitas 16 KB, dan lakukan tes perangkat nyata. Cadangkan keystore secara aman; jangan commit `android/key.properties` atau keystore.
3. Lengkapi App content/Data Safety, listing dan Play App Signing. Unggah ke **Testing → Closed testing**, tambahkan tester, publikasikan track dan bagikan link opt-in. Untuk akun personal yang dibuat setelah **13 November 2023**, akses produksi mensyaratkan minimal **12 tester terus opt-in selama 14 hari berturut-turut**; bukan syarat universal untuk membuat track.

Rujukan Play Console Help: target API (`11926878`), penghapusan akun (`13327111`), pengujian akun personal baru (`14151465`).