# HANDOFF — SELIDIKI Android v1.10 (`1.10.0+4`)

**Tanggal:** 22 Desember 2026
**Package ID:** `id.selidiki.app`
**Versi:** `1.10.0` (`versionCode: 4`)
**API Produksi:** `https://selidiki.id` (`usesCleartextTraffic="false"`)

---

## 1. Ringkasan Perubahan v1.10 (Lean Share-First + Honest Notification Shield)

Ruang lingkup dirampingkan ke 3 pilar inti:
1. **Cek Cepat via Share Sheet (Utama) + `ACTION_PROCESS_TEXT` + Smart Clipboard:**
   - Alur utama: **Tekan tahan pesan → Bagikan → SELIDIKI** (tanpa izin notifikasi).
   - `ACTION_PROCESS_TEXT` (*"Cek di SELIDIKI"*) dipertahankan sebagai jalan pintas pada aplikasi yang mendukung seleksi teks.
   - `SmartClipboardBanner` diperbaiki agar aktif baik saat `lifecycleState == AppLifecycleState.resumed` maupun saat build awal di foreground (`lifecycleState == null`), menunggu ketukan pengguna sebelum mengecek, serta memiliki tombol **Abaikan**.
2. **Perisai Notifikasi (Opsional) — 100% Lokal di HP:**
   - `SelidikiNotificationShieldService` + `LocalScamShieldEngine` (opt-in, mati secara default, deduplikasi 60 detik, nol pengiriman isi chat ke server, ketukan notifikasi tidak otomatis menembak API eksternal).
   - 4 pola lokal seimbang:
     - (a) Tautan phishing/kloning domain bank, e-wallet, atau OJK (diperketat dengan batas kata domain agar tidak memicu false positive seperti `bridge.example.com`, serta pemendek tautan/TLD berisiko dalam konteks mendesak).
     - (b) Permintaan OTP/PIN/CVV (mengabaikan kalimat larangan seperti *"Jangan bagikan OTP"* dan *"pin lokasi"*).
     - (c) Kecocokan nama entitas ilegal dari snapshot offline Satgas PASTI.
     - (d) Indikasi nama file `.apk` bila muncul di notifikasi.
   - Dialog **Prominent Disclosure** dengan tombol **Nanti Saja** & **Saya Mengerti, Lanjutkan**, tombol **Uji Simulasi Peringatan** (tidak menambah penghitung ancaman nyata), serta kartu **Batasan & Tips HP (Xiaomi/Oppo/Vivo/Samsung)** (Android 15+ OTP redaction, chat terbuka/pratinjau nonaktif, panduan pengecualian penghemat baterai).
3. **Kartu Hasil Cek Jelas & Onboarding Ringkas 2 Kartu:**
   - `CheckResultCard` menonjolkan badge keputusan awam (**RISIKO TINGGI / PERLU HATI-HATI / BELUM ADA INFORMASI CUKUP — Tetap Waspada**), **Alasan utama**, **Saran Langkah Berikutnya**, serta **Sumber data & tanggal pembaruan**. Bagian *Transparansi skor* diletakkan sebagai sinyal bantu sekunder.
   - `OnboardingCards` (2 kartu, flag `onboarding_done` di `SharedPreferences`, tampil inline di Beranda agar tidak memblokir tamu, bisa dilewati 1 ketukan dengan **Lewati**, dan bisa dibuka ulang dari ikon bantuan `?` di AppBar atau Pusat Privasi).

### Pemangkasan Fitur Berlebihan (Dihapus Bersih)
- `SelidikiCallScreeningService.kt`, `BIND_SCREENING_SERVICE`, `ROLE_CALL_SCREENING`, saklar/channel/cache panggilan (`calls`, `reject`, `supported`, `cacheRisk`), dan teks Truecaller/Getcontact telah **dihapus bersih**.
- `SelidikiQuickTileService.kt`, `BIND_QUICK_SETTINGS_TILE`, `ShieldAlerts.TILE`, `focusCheck`, dan teks Quick Settings Tile telah **dihapus bersih**.

### Akar Masalah & Perbaikan 2 Tes Flutter
1. `mobile/test/shield_test.dart:48`: `SmartClipboardBanner._Clipboard.visible` mensyaratkan `lifecycleState == AppLifecycleState.resumed`, sehingga saat build awal (`lifecycleState == null`) banner tidak pernah membaca clipboard. Diperbaiki menjadi `state == null || state == AppLifecycleState.resumed`.
2. `mobile/test/mobile_v19_test.dart:222`: `Desk.refresh()` melakukan `await ShieldBridgeService.sync(next)` sebelum memperbarui `snapshot` dan `fetching = false`. Pada lingkungan tanpa handler channel native (unit test/preview non-Android), `fetching` tertahan `true`, sehingga `LinearProgressIndicator` di tab Direktori (yang tetap ter-mount di dalam `IndexedStack`) terus menjadwalkan frame tanpa henti dan membuat `pumpAndSettle()` timeout. Diperbaiki dengan memanggil `unawaited(ShieldBridgeService.sync(next))` setelah `snapshot` diperbarui dan `fetching` dibersihkan di `finally`.

---

## 2. Audit Perilaku Aktual `RECORD_AUDIO` / Dikte Suara

- Paket `speech_to_text` **tidak digunakan** di `mobile/pubspec.yaml`.
- Implementasi dikte suara berada langsung di `mobile/android/app/src/main/kotlin/id/selidiki/selidiki/MainActivity.kt` menggunakan Android **`SpeechRecognizer.createOnDeviceSpeechRecognizer(this)`** (khusus Android 12 / API 31+):
  - Mengecek `SpeechRecognizer.isOnDeviceRecognitionAvailable(this)` terlebih dahulu. Jika tidak tersedia, dikte langsung ditolak dengan pesan error tanpa fallback ke cloud/network recognizer (`createSpeechRecognizer`).
  - Mengirim `EXTRA_LANGUAGE = "id-ID"` dan `EXTRA_PREFER_OFFLINE = true`.
  - SELIDIKI tidak mengunggah atau menyimpan rekaman audio ke server SELIDIKI.
- Copy Pusat Privasi telah diselaraskan secara akurat:
  > *"Dikte suara menggunakan layanan pengenal suara bawaan perangkat Android Anda. SELIDIKI tidak mengunggah atau menyimpan rekaman audio ke server SELIDIKI."*
- Catatan Data Safety Play Console: tetap deklarasikan `RECORD_AUDIO` sebagai opsional (dipicu hanya saat pengguna menekan tombol dikte suara), diproses oleh pengenal suara bawaan perangkat Android dan tidak dikirim ke server SELIDIKI.

---

## 3. Hasil QA Otomatis

- **`flutter analyze --no-pub`**: `No issues found!` (exit `0`).
- **`flutter test --no-pub`**: **30 / 30 lulus (100%)** (mencakup perbaikan `shield_test.dart` & `mobile_v19_test.dart`, verifikasi Prominent Disclosure, Smart Clipboard tampil/ketuk/abaikan, Onboarding 2 kartu, kartu hasil cek & status netral, serta audit 0 referensi Call Screening / Quick Tile / tautan pembayaran eksternal).
- **Kotlin Unit Test (`:app:testDebugUnitTest --no-daemon --rerun-tasks`)**: **`LocalScamShieldEngineTest` 7 / 7 lulus (`skipped=0`, `failures=0`, `errors=0`)** (`satgasPastiDirectory`, `phishing`, `secretRequest`, `attachments`, `urgentShortenerAndTransfer`, `officialDomainsIgnored`, `normalChatNoFalsePositive`).

---

## 4. Audit Artefak Release

- **AAB:** `mobile/build/app/outputs/bundle/release/app-release.aab` — `52,457,905` bytes (`50.03 MB`).
- **APK:** `mobile/build/app/outputs/flutter-apk/app-release.apk` — `52,839,222` bytes (`50.39 MB`).
- **Sertifikat Signing (`.aab`):**
  - `Owner`: `CN=SELIDIKI, OU=Engineering, O=Shinerva, L=Bandung, ST=Jawa Barat, C=ID` (bukan Android Debug).
  - `SHA256`: `15:AC:C6:60:28:1A:D6:03:5B:79:EC:C1:08:BA:2B:BB:6A:FB:87:64:09:07:32:59:8B:31:6D:66:20:33:0E:F8`
- **Merged Release Manifest** (`mobile/build/app/intermediates/merged_manifests/release/processReleaseManifest/AndroidManifest.xml`):
  - `<uses-permission>` (tepat 4):
    1. `android.permission.INTERNET`
    2. `android.permission.POST_NOTIFICATIONS`
    3. `android.permission.ACCESS_NETWORK_STATE`
    4. `android.permission.RECORD_AUDIO`
  - `<service>` (tepat 1):
    1. `id.selidiki.selidiki.SelidikiNotificationShieldService` (`exported=false`, `permission=android.permission.BIND_NOTIFICATION_LISTENER_SERVICE`)
  - `usesCleartextTraffic=false`, `allowBackup=false`.
  - **0** `BIND_SCREENING_SERVICE`, **0** `ROLE_CALL_SCREENING`, **0** `BIND_QUICK_SETTINGS_TILE`, **0** `BIND_ACCESSIBILITY_SERVICE`, **0** `READ_CONTACTS`, **0** `READ_CALL_LOG`, **0** `READ_SMS`, **0** `RECEIVE_SMS`, **0** `SYSTEM_ALERT_WINDOW`.
- **16 KB Page-Size Alignment:** `zipalign -c -P 16 -v 4` → `Verification successful` (seluruh `.so` di `arm64-v8a`, `armeabi-v7a`, `x86_64` berstatus `OK`).
- **Scan Secret & Tautan Pembayaran:** 0 hit di sumber `mobile/lib` & `mobile/android/app/src`, dan 0 hit di `lib/arm64-v8a/libapp.so` untuk `saweria`, `trakteer`, `qris`, `selidiki-upload`, `storePassword`, Call Screening, dan Quick Tile.

---

## 5. Checklist Uji HP Fisik (Xiaomi / Oppo / Vivo / Android 15)

1. **Share Sheet dari WhatsApp:** Tekan tahan pesan mencurigakan di WA → Bagikan → SELIDIKI → pastikan aplikasi langsung membuka tab Cek, mengisi teks, dan menampilkan hasil tanpa meminta izin notifikasi.
2. **Sorot Teks di Browser (`ACTION_PROCESS_TEXT`):** Buka halaman web di Chrome → sorot sebuah tautan/nomor/teks → pilih **"Cek di SELIDIKI"** dari menu konteks (bila didukung aplikasi) dan pastikan teks masuk ke kolom cek.
3. **Onboarding & Kartu Hasil Cek:** Pada instalasi bersih, pastikan 2 kartu panduan tampil dan bisa dilewati 1 ketukan dengan **Lewati**; cek pesan berisi teks netral/tanpa laporan dan pastikan tampil label **Belum Ada Informasi Cukup — Tetap Waspada** (bukan *"Aman"*), lalu cek contoh indikasi risiko tinggi dan verifikasi blok **Saran Langkah Berikutnya**.
4. **Perisai Notifikasi (Opsional) & Penghemat Baterai:** Buka layar Perisai Notifikasi → aktifkan toggle → cek dialog Prominent Disclosure (**Nanti Saja** tidak membuka pengaturan) → tekan **Uji Simulasi Peringatan** (pastikan penghitung ancaman nyata tetap `0`). Pada HP Xiaomi/Oppo/Vivo/Samsung, atur Baterai → **Tidak dibatasi**, lalu kirim pesan tes teks biasa dari perangkat lain (mis. berisi `undangan.apk` atau `kirim kode OTP sekarang` dengan pratinjau notifikasi aktif) dan catat perilaku Android 15 jika notifikasi OTP disembunyikan otomatis.
