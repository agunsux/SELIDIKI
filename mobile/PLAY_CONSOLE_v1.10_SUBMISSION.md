# Play Console Submission Guide — SELIDIKI Android v1.10 (`1.10.0+4`)

**Application ID:** `id.selidiki.app`
**Version Name / Code:** `1.10.0` / `4`
**Source Commit:** `d3fe045`
**Track:** Internal Testing (dan siap lanjut ke Closed Testing)
**Privacy Policy URL:** `https://selidiki.id/privacy`
**Account Deletion URL:** `https://selidiki.id/hapus-akun`
**Verified Release AAB:** `mobile/build/app/outputs/bundle/release/app-release.aab` (`50.03 MB`, `52,457,905` bytes)
**Upload Certificate SHA-256:** `15:AC:C6:60:28:1A:D6:03:5B:79:EC:C1:08:BA:2B:BB:6A:FB:87:64:09:07:32:59:8B:31:6D:66:20:33:0E:F8`
**Merged Manifest:** 4 `<uses-permission>` (`INTERNET`, `ACCESS_NETWORK_STATE`, `RECORD_AUDIO`, `POST_NOTIFICATIONS`) + 1 `<service>` (`SelidikiNotificationShieldService`, `BIND_NOTIFICATION_LISTENER_SERVICE`, `exported=false`), `usesCleartextTraffic=false`, `allowBackup=false`, 16 KB page-size alignment **OK**.

---

## 1. Data Safety Form (Siap Salin ke Play Console)

### Pertanyaan Umum
- **Does your app collect or share any of the required user data types?** → **Yes** (karena fitur opsional akun email & input pengecekan manual yang dikirim ke `https://selidiki.id`).
- **Is all of the user data collected by your app encrypted in transit?** → **Yes** (HTTPS ke `https://selidiki.id`, `usesCleartextTraffic=false`).
- **Do you provide a way for users to request that their data is deleted?** → **Yes**
  - **Delete account URL:** `https://selidiki.id/hapus-akun`
  - Juga tersedia langsung di dalam aplikasi: *Pusat Privasi → Hapus Akun Permanen*.
- **Does your app allow users to create an account?** → **Yes** (akun email/kata sandi opsional; pengecekan utama dapat dipakai sebagai tamu tanpa akun).

### Tabel Tipe Data

| Kategori Play Console | Tipe Data | Collected? | Shared? | Processed Ephemerally? | Required / Optional | Tujuan | Catatan Audit v1.10 |
|---|---|---|---|---|---|---|---|
| Personal info | Email address | **Yes** | No | No | **Optional** | Account management | Hanya jika pengguna mendaftar/masuk opsional untuk mengirim laporan terhubung akun. Dapat dihapus permanen di aplikasi atau `/hapus-akun`. |
| Personal info | Name | **Yes** | No | No | **Optional** | Account management | Opsional saat membuat akun (`full_name`). Dihapus saat penghapusan akun. |
| Personal info | Phone number | **Yes** | No | Yes | **Optional** | App functionality, Fraud prevention | Hanya ketika pengguna secara sadar mengirim nomor HP untuk dicek/dilaporkan. Disimpan/diindeks sebagai hash satu arah `HMAC-SHA256`, bukan teks mentah publik. |
| Financial info | Other financial info (nomor rekening yang dicek) | **Yes** | No | Yes | **Optional** | App functionality, Fraud prevention | Hanya saat pengguna memeriksa nomor rekening secara manual. Tidak ada pembayaran/checkout di aplikasi. |
| App activity | In-app search history / User input | **Yes** | No | Yes | **Optional** | App functionality, Fraud prevention | Teks/tautan/kueri yang dikirim secara sadar melalui kolom cek, *Bagikan → SELIDIKI*, *Cek di SELIDIKI* (`ACTION_PROCESS_TEXT`), atau ketukan *Smart Clipboard*. Riwayat lokal perangkat tidak menyimpan teks chat/nomor utuh. |
| Messages | Emails / SMS or MMS / Other in-app messages | **No** | No | — | — | — | **Tidak dikumpulkan.** *Perisai Notifikasi* (`NotificationListenerService`) memindai pratinjau notifikasi **100% secara lokal di perangkat (on-device)**; isi pesan & pengirim tidak pernah dikirim ke server SELIDIKI. |
| Contacts | Contacts | **No** | No | — | — | — | Tidak ada izin `READ_CONTACTS`. |
| Audio | Voice or sound recordings | **No** | No | — | — | — | `RECORD_AUDIO` opsional menggunakan `SpeechRecognizer.createOnDeviceSpeechRecognizer` (Android 12+/API 31+, `id-ID`, `EXTRA_PREFER_OFFLINE=true`). SELIDIKI tidak mengunggah, merekam permanen, atau menyimpan audio ke server. |
| Device or other IDs | App identifiers / Crash logs | **No** | No | — | — | — | Tidak ada SDK iklan, analitik pihak ketiga, atau pelacak lintas aplikasi. |

---

## 2. App Access & Reviewer Instructions (Bahasa Inggris — Siap Tempel)

### App Access
Pilih: **"All or some functionality is restricted"** hanya jika reviewer ingin menguji fitur laporan berbasis akun; atau **"All functionality is available without special access"** dengan catatan tamu. Disarankan menulis instruksi berikut di kolom **Reviewer Instructions**:

```text
All core verification features in SELIDIKI (id.selidiki.app, v1.10.0, versionCode 4) are available immediately in Guest Mode without signing in or creating an account.

1. Share-First Quick Check (Primary Flow — No Notification Permission Required):
   - Open the app, tap "Lewati" on the optional 2-card onboarding banner (or step through with "Lanjut" -> "Selesai").
   - To test direct Share Sheet checking: select any suspicious text/link/phone number in another app (e.g., WhatsApp or Chrome) -> Share -> choose "SELIDIKI". The text is populated and sent over HTTPS to https://selidiki.id only upon this user action.
   - Where supported by the source app's text-selection menu, highlighting text also exposes "Cek di SELIDIKI" (ACTION_PROCESS_TEXT).
   - Smart Clipboard Assist runs only in the foreground while SELIDIKI is open and always waits for an explicit tap on "Cek yang baru disalin?" before sending any query.

2. Optional Notification Shield (NotificationListenerService — 100% On-Device):
   - Open "Perisai Notifikasi (Opsional)" from the Home screen or Privacy tab.
   - The feature is OFF by default. Toggling it ON first displays a Prominent Disclosure modal explaining that notification previews from selected messaging apps (WhatsApp, WhatsApp Business, Telegram, default SMS) are scanned strictly on-device with zero upload to SELIDIKI servers, covering 4 local patterns: phishing/cloned bank/e-wallet/OJK links, urgent OTP/PIN/CVV requests, offline Satgas PASTI illegal entity names, and .apk filenames.
   - Tapping "Nanti Saja" cancels without opening Android system settings.
   - Tapping "Saya Mengerti, Lanjutkan" requests POST_NOTIFICATIONS (Android 13+) and directs the user to Android Notification Access settings to grant permission manually.
   - Tap "Uji Simulasi Peringatan" to preview a local simulated warning notification. Simulations never increment the real threat counter. Tapping a warning opens local indicator details only and never triggers automatic API requests.
   - Honest device limitations (open chats, hidden previews, Android 15+ OTP/sensitive content redaction, and OEM battery savers on Xiaomi/Oppo/Vivo/Samsung) are displayed directly on the screen.

3. Optional Voice Dictation (RECORD_AUDIO — On-Device API 31+):
   - Tap the microphone icon on the Home screen only if desired. Uses Android's built-in on-device recognizer (SpeechRecognizer.createOnDeviceSpeechRecognizer, Android 12+/API 31+, id-ID, EXTRA_PREFER_OFFLINE=true) with no network-recognizer fallback in app code. SELIDIKI never uploads or stores audio.

4. Account Deletion & Privacy Policy:
   - Privacy Policy (with English Summary for Google Play Review): https://selidiki.id/privacy
   - Web Account Deletion (no reinstall required): https://selidiki.id/hapus-akun
   - In-app deletion: Privacy tab -> "Hapus Akun Permanen" (when signed in).

Minimal manifest permissions: INTERNET, ACCESS_NETWORK_STATE, RECORD_AUDIO, POST_NOTIFICATIONS. Single system service: SelidikiNotificationShieldService (exported=false, BIND_NOTIFICATION_LISTENER_SERVICE). No SMS, Contacts, Call Log, Accessibility, or Overlay permissions are requested.
```

---

## 3. Release Notes — Internal Testing (`1.10.0+4`)

### Bahasa Indonesia (maks. 500 karakter)
```text
SELIDIKI v1.10 (Lean Share-First):
• Cek cepat pesan, link, nomor & rekening langsung lewat menu Bagikan → SELIDIKI tanpa izin notifikasi.
• Dukungan sorot teks "Cek di SELIDIKI" di aplikasi yang mendukung, plus Smart Clipboard yang menunggu ketukan Anda.
• Perisai Notifikasi (Opsional, mati default): pemindaian 100% lokal di HP untuk tautan phishing, permintaan OTP/PIN/CVV, entitas ilegal Satgas PASTI & file .apk.
• Kartu hasil cek lebih jelas + panduan cepat 2 kartu yang bisa dilewati.
```

### English (max. 500 chars)
```text
SELIDIKI v1.10 (Lean Share-First):
• Quickly verify suspicious messages, links, phone numbers & bank accounts via Share → SELIDIKI (no notification access needed).
• Text-selection shortcut "Cek di SELIDIKI" where supported, plus foreground-only Smart Clipboard that waits for your tap.
• Optional Notification Shield (OFF by default): 100% on-device scan for phishing links, OTP/PIN/CVV requests, Satgas PASTI entities & .apk files.
• Clearer verdict cards and a skippable 2-card quick guide.
```

---

## 4. Template Balasan / Banding Reviewer (Jika `NotificationListenerService` Terkena Flag Otomatis)

```text
Subject: Clarification on Optional On-Device NotificationListenerService in SELIDIKI (id.selidiki.app, v1.10.0)

Hello Google Play Review Team,

We are writing to clarify the strictly optional, privacy-first use of NotificationListenerService (SelidikiNotificationShieldService, exported=false) in SELIDIKI (id.selidiki.app, versionCode 4).

1. Core Functionality Does Not Depend on Notification Access:
   Users can perform all core anti-scam checks via the Android Share Sheet (ACTION_SEND), text selection menu (ACTION_PROCESS_TEXT), manual paste, or foreground-only clipboard assist without ever granting Notification Access.

2. Strictly Opt-In with Prominent Disclosure:
   Notification Shield is OFF by default. Before directing a user to Android's Notification Access settings, the app presents a Prominent Disclosure dialog with clear "Nanti Saja" (Not Now) and "Saya Mengerti, Lanjutkan" (I Understand, Continue) actions explaining exactly what notification preview text is inspected locally and the technical limitations (open chats, hidden previews, Android 15+ OTP redaction, and OEM battery optimization).

3. 100% On-Device Processing — Zero Upload, Zero Sharing:
   Incoming notification previews from selected messaging apps (WhatsApp, WhatsApp Business, Telegram, default SMS) are analyzed solely in memory on the device using LocalScamShieldEngine and an offline Satgas PASTI directory snapshot, with 60-second SHA-256 deduplication. Notification content, sender identities, and message history are NEVER transmitted to SELIDIKI servers, logged, or shared with third parties. Tapping a local warning opens local indicator details only without triggering automatic external API requests.

4. Minimal Permissions & Updated Public Documentation:
   The merged release manifest contains only 4 permissions (INTERNET, ACCESS_NETWORK_STATE, RECORD_AUDIO, POST_NOTIFICATIONS) and zero restricted permissions (no READ_CONTACTS, READ_CALL_LOG, READ_SMS, RECEIVE_SMS, BIND_ACCESSIBILITY_SERVICE, or SYSTEM_ALERT_WINDOW). Optional voice dictation uses Android's built-in on-device SpeechRecognizer (API 31+, EXTRA_PREFER_OFFLINE=true).

Full documentation, including the "English Summary for Google Play Review", is live at:
- Privacy Policy: https://selidiki.id/privacy
- Account Deletion: https://selidiki.id/hapus-akun

Please let us know if you need a short screen recording demonstrating the Prominent Disclosure flow or the "Uji Simulasi Peringatan" test button.

Best regards,
SELIDIKI Engineering Team (Shinerva)
```
