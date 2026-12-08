# SELIDIKI — Google Play Closed Testing

**Jangan unggah bundle bertanda tangan debug.** ID `id.selidiki.selidiki`, versi `1.9.0` / `1`, target API 36. Jika paket pernah dipakai di Play, gunakan upload key terdaftar dan naikkan versionCode melampaui unggahan terdahulu.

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
| Laporan | Jika server mengizinkan, target, kronologi, kategori dan referensi bukti dikirim untuk moderasi. Pelaporan dengan sesi email belum didukung backend produksi. |
| Mikrofon | Opsional saat memilih dikte; Android 12+ dengan pengenal on-device Bahasa Indonesia. Tidak ada fallback pengenal cloud atau pengiriman audio oleh aplikasi. |
| Riwayat lokal | Maks. 80 ringkasan tanpa chat, URL, atau nomor utuh. Dapat dicari, dihapus dan dinonaktifkan. Tidak menghapus akun. |
| Lainnya | Tidak ada Firebase, SDK iklan, akses kontak/SMS/lokasi, atau upload foto. Berbagi kartu memakai sistem Android. Koneksi aplikasi produksi HTTPS. Konfirmasi pengumpulan, pembagian dan retensi sisi server sebelum mengirim deklarasi. |

**Gerbang kebijakan:** Pendaftaran dalam aplikasi memerlukan jalur penghapusan akun/data dalam aplikasi **dan** halaman publik fungsional. Jalur khusus penghapusan akun belum terverifikasi; hapus riwayat dan alur sanggah bukan penggantinya. Selesaikan sebelum tinjauan, atau nonaktifkan pendaftaran dalam aplikasi dan evaluasi kembali kebijakan untuk build tersebut.

## Signing dan unggah

1. Jika belum ada upload key terdaftar, buat lokal dengan JDK:
   ```powershell
   keytool -genkeypair -v -keystore "$HOME/.android/selidiki-upload.jks" -alias selidiki-upload -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Salin `android/key.properties.example` ke `android/key.properties`, isi nilai lokal, dan cadangkan keystore secara aman. Dari `mobile`, jalankan:
   ```powershell
   flutter build appbundle --release --dart-define=API_BASE_URL=https://selidiki.id
   ```
   Pastikan sertifikat AAB adalah upload key pemilik, periksa kompatibilitas 16 KB dan lakukan tes perangkat nyata.
3. Lengkapi App content/Data Safety, listing dan Play App Signing. Unggah ke **Testing → Closed testing**, tambahkan tester, publikasikan track dan bagikan link opt-in. Untuk akun personal yang dibuat setelah **13 November 2023**, akses produksi mensyaratkan minimal **12 tester terus opt-in selama 14 hari berturut-turut**; bukan syarat universal untuk membuat track.

Rujukan Play Console Help: target API (`11926878`), penghapusan akun (`13327111`), pengujian akun personal baru (`14151465`).