# SELIDIKI v1.3 — Beta Rp 0 Release Handoff

**Status:** Siap rilis Public Beta Rp 0 (`SQLite WAL` + Web Voice `id-ID` + WA/TG Text/Link/Rekening + Deploy VPS Port `3004`).

## 1. Keputusan Arsitektur Final (3 Blocker Audit Terselesaikan)

1. **Database SQLite (WAL) di VPS:**
   - Menggunakan SQLite dalam mode `WAL` dengan pool serial (`min: 1, max: 1`, `busy_timeout = 5000`) di `/var/www/selidiki/data/selidiki.db` (izin ketat `chmod 750` direktori / `chmod 600` env).
   - Mendukung variabel `SQLITE_PATH` (prioritas utama) maupun `SQLITE_DB_PATH` (kompatibilitas).
   - Menjaga 100% stabilitas memori pada VPS 2 GB RAM tanpa migrasi PostgreSQL selama Public Beta.
2. **Nol Media Mentah & PII ke Gemini Free Tier (Patuh Terms & UU PDP No. 27/2022):**
   - **Web PWA (`dashboard/`):** Input suara memakai **Web Speech API (`id-ID`)** bawaan browser (dengan *graceful fallback* ke kotak tempel teks jika browser tidak mendukung) dan `Permissions-Policy: microphone=(self)`. Audio mentah tidak pernah diunggah ke server atau AI eksternal; hanya transkrip teks ter-sanitasi yang dikirim ke mesin aturan lokal.
   - **Backend (`backend/services/scanService.js`):** Seluruh jalur `scanMessage` dan `scanUrl` kini berjalan 100% pada mesin aturan lokal (`ScamAnalyzerService` + heuristik URL lokal, Rp 0 AI). `scanScreenshot` mengembalikan HTTP `422` (`SCREENSHOT_UNSUPPORTED_BETA`) secara bersih tanpa memanggil Gemini.
   - **WhatsApp & Telegram Bot (`backend/services/botAssistantService.js`):** Cek teks, forward chat, nomor HP, rekening, dan tautan berjalan lokal di SQLite + rule engine. Voice note, audio, gambar, dan screenshot menerima balasan sopan Bahasa Indonesia (petunjuk singkat + tautan Web PWA `/check`, 0 biaya kuota, 0 panggilan Gemini).
3. **Nol Cron di VPS (`ENABLE_CRON=false`):**
   - Tidak ada cron job SELIDIKI di crontab VPS.
   - Sinkronisasi data publik terkurasi dijalankan dari GitHub Actions (`.github/workflows/selidiki-data-sync.yml`) menuju endpoint terlindungi `POST /api/v1/internal/seed-sync` (`x-api-key` dicocokkan *timing-safe* dengan `SELIDIKI_INTERNAL_API_KEY`).
   - Setiap data masuk melalui `SeedSyncService` dideduplikasi, diberi `source: 'auto_extracted'`, status awal `PENDING` (tidak langsung menaikkan skor risiko publik), dan `confidence: 25`.

## 2. Perubahan Utama v1.3 Beta Rp 0

- **Unified Single-Process Server (`server.js` + `ecosystem.config.cjs`):** 1 proses PM2 `selidiki-app` di `127.0.0.1:3004` (`max_memory_restart: '300M'`, `--max-old-space-size=320`) yang melayani Express `/health` + `/api/v1/*` sekaligus Next.js PWA (`/` hingga `/api/selidiki/*`).
- **Endpoint & Guard Baru:**
  - `POST /api/v1/internal/seed-sync` (proteksi `x-api-key` timing-safe, dedup, `PENDING`, `auto_extracted`, `confidence: 25`)
  - `POST /api/v1/waitlist` (hash HMAC-SHA256 email — tidak pernah menyimpan email mentah)
  - `GET /api/v1/radar` (statistik agregat anonim, `Cache-Control: public, s-maxage=60, stale-while-revalidate=300`)
  - `QuotaGuardService` (kuota harian ringan berbasis SQLite `daily_quota_usage` dengan hash HMAC aktor/IP, HTTP `429` bersih)
- **Web PWA (`dashboard/`):**
  - Beranda 1-layar: tombol mikrofon besar Web Speech API `id-ID`, 1 kotak tempel pintar (chat/nomor/rekening/link), dan tombol CTA WhatsApp otomatis apabila `NEXT_PUBLIC_WA_BOT_NUMBER` diisi (satu-satunya `NEXT_PUBLIC_*` yang diizinkan di `dashboard/scripts/scan.mjs`, dibaca server-side di `dashboard/lib/bot-links.ts`).
  - `/pricing` (mode Free Beta `MONETIZATION_ENABLED=false`, *"Paket Pro & Verified UMKM Coming Soon — 100% Gratis Selama Public Beta"*, formulir daftar tunggu tanpa payment gateway).
  - `/radar` (tren modus agregat anonim, `Cache-Control: public, s-maxage=60, stale-while-revalidate=300`).
  - `/privacy` & `/privasi` (Kebijakan Privasi UU PDP No. 27/2022).
  - Status netral wajib untuk entitas tanpa laporan: `"Belum ada laporan tercatat — tetap waspada"`.
- **Keamanan & Pertahanan Regresi yang Dipertahankan:**
  - Pengecualian log Morgan untuk `GET /api/v1/webhooks/whatsapp` (agar `hub.verify_token` tidak tercatat).
  - Skor velocity strictly berbasis volume 24 jam (`0 -> 0`, `1–3 -> 5`, `4–10 -> 15`, `>10 -> 25`).
  - Penghapusan jalur Gemini klien Flutter + pemindaian canary Gemini & secret di `dashboard/scripts/scan.mjs`.

## 3. Operasional & Aktivasi Lanjutan

Lihat panduan operasional lengkap pada `DEPLOY_SELIDIKI_OPS.md` untuk:
- Struktur direktori VPS `/var/www/selidiki` dan berkas `.env.production` (`chmod 600`)
- Pengaturan GitHub Secrets (`SELIDIKI_API_URL`, `SELIDIKI_INTERNAL_API_KEY`) untuk workflow `selidiki-data-sync.yml`
- Aktivasi Caddy dari `/etc/caddy/selidiki.caddy.ready` saat DNS `selidiki.id` sudah diarahkan ke `139.190.110.49`
- Aktivasi kanal opsional WhatsApp Cloud API & Telegram Bot
