# SELIDIKI v1.11 & v1.11-A — Handoff Rilis (14 Desember 2026)

**Gerbang lokal Stage 5 lulus 100%.** Dibangun di atas baseline `940766a` (commit `main`).

## Ringkasan Perubahan

### 1. Ekspansi Data Valid & Legal Rp 0 (v1.11)
- **Whitelist Resmi Indonesia (`verified_entities`, 267 entitas):**
  - `bi_legal_ewallet_pjp.json` (`category: 'ewallet_bi'`, 16 PJP/e-wallet berizin BI lengkap PT resmi, domain, dan `official_cs`).
  - `ojk_legal_sekuritas.json` (`category: 'sekuritas_ojk'`, 25 sekuritas/APERD berizin OJK lengkap kode broker/status APERD, domain, dan `official_cs`).
  - Migrasi idempotent `backend/db/regulatorySchema.js` memperluas `CHECK` kategori + kolom `official_cs_json` tanpa menulis apa pun saat `SKIP_STARTUP_DB_BOOTSTRAP=true` (`readOnly: true`).
  - Deteksi impersonation otomatis pada `verifiedEntityService.js` + `universalSearchService.js` (termasuk pengaman batas token untuk alias pendek seperti `ovo`).
- **Ekspansi Ilegal Resmi Indonesia (`indonesia_local`):**
  - `ojk_satgas_pasti.json`: +20 entitas resmi OJK Satgas PASTI 2025–2026 (total 129 entitas bernama + 65 `url_indicators`).
  - `bappebti_illegal.json`: +3 URL terverifikasi Siaran Pers Bappebti Mei 2025 (total 129 entitas; `my.hfx.co.id` dikecualikan karena PT HFX Internasional Berjangka berizin `877/BAPPEBTI/SI/1/2006`).
- **2 Feed Threat-Intel Global Minim False Positive (`global_threat_intel`):**
  - `cert_pl_phishing` (`https://hole.cert.pl/domains/domains.txt`, cap `<= 6.000`, prioritas domain terkait Indonesia).
  - `phishing_army` (`https://phishing.army/download/phishing_army_blocklist_extended.txt`, cap `<= 6.000`, prioritas domain terkait Indonesia + tail-slice untuk meminimalkan tumpang tindih).
  - Graceful `SKIPPED` bila satu sumber gagal; total 11 sumber otomatis pada `npm run sync:feeds` dan `.github/workflows/selidiki-data-sync.yml`.

### 2. Upgrade PWA A2HS, App Shortcuts, Web Share Target & Quick-Check Norek/No. HP (v1.11)
- **Manifest (`dashboard/app/manifest.ts`):** `display: "standalone"`, `start_url: "/check?source=pwa"`, 4 ikon PNG RGB opaque, 3 App Shortcuts (`Cek Rekening`, `Cek Nomor HP`, `Lapor Penipuan`), dan `share_target` GET `/check` (`title`, `text`, `url`).
- **Smart Install Prompt (`dashboard/components/pwa-install-banner.tsx`):** Auto-hide di mode standalone, tangkap `beforeinstallprompt` (Android/Chrome/Edge) dengan cooldown dismiss 7 hari, panduan 2 langkah iOS Safari, dan tombol pemicu instalasi ringan di `/` & `/check`.
- **Service Worker (`dashboard/public/sw.js`, `selidiki-pwa-v2`):** Stale-while-revalidate khusus aset publik ringan (`/api/v1/public/banks`, `/api/selidiki/public/banks`, `/api/v1/public/verified-entities?category=pindar_ojk`, ikon PWA), pembersihan cache lama pada `activate`, dan bypass ketat network-only untuk `/admin*`, `/api/admin/*`, `/login`, `/signup`, `/account`, serta seluruh request non-GET.
- **Quick-Check Mobile-First (`quick-check.tsx`, `check-desk.tsx`, `bank-picker.tsx`, `recent-checks.tsx`):** 4 tab cepat (`Semua (Auto)`, `No. Rekening`, `No. HP`, `Link / Chat`), parsing aman `?mode=`/`?q=`/`share_target` (anti-XSS), searchable picker 104 bank BI-FAST (bank populer di atas), tombol Tempel Clipboard, normalisasi `08...`/`+62...` & digit rekening, serta riwayat lokal `localStorage` maks. 5 item **hanya bentuk termasking** + tombol `Hapus Riwayat`.

### 3. Otomatisasi Bulanan Tanggal 5 — Ekstraktor Publik X Anti-Fitnah & Recency Decay (v1.11-A)
- **Skema & DI:** Tabel idempotent `social_signal_staging` (unique `(entity_type, entity_hash, author_hash)`), `monthly_maintenance_runs`, dan kolom `entities.recency_decayed` melalui `SocialSignalRepository` → `SocialSignalService` + `MonthlyMaintenanceService`.
- **Anti-Fitnah & UU PDP No. 27/2022:** ZERO raw PII & ZERO raw tweet tersimpan; HMAC-SHA256 dihitung sisi server; promosi ke `entities` (`source_name = 'social_public_x'`, `source_type = 'auto_extracted'`, skor konservatif `30` = `PERLU_DIWASPADAI`) hanya jika `COUNT(DISTINCT author_hash) >= 3` dalam 90 hari (cap 500/bulan).
- **Recency Decay Nomor HP:** Indikator HP `social_public_x`/`auto_extracted` tanpa laporan terverifikasi > 180 hari otomatis diturunkan ke `risk_score = 0, recency_decayed = 1`; baris staging unpromoted > 120 hari dibersihkan.
- **Label Netral & Hak Sanggah:** Ditampilkan konsisten di API, Web (`/`, `/check`), Bot WhatsApp, dan Telegram (*"Pernah disebut di beberapa laporan publik media sosial (belum terverifikasi resmi)"* + tautan `/sanggah`).
- **Endpoint Internal (`x-internal-api-key`):** `POST /api/v1/internal/social-signals/ingest` dan `POST /api/v1/internal/maintenance/monthly`.
- **GitHub Actions & Admin Panel:** Workflow `.github/workflows/selidiki-monthly-update.yml` (`cron: '0 2 5 * *'` / tanggal 5 pukul 09:00 WIB + `workflow_dispatch` `dry_run`), CLI `backend/scripts/runMonthlySocialExtract.js` (TwitterAPI.io prioritas #1, Apify prioritas #2, cap 2.000 tweet/bulan, graceful `SKIPPED` exit 0 jika secret kosong), serta kartu **Otomatisasi Bulanan (Tanggal 5 Tiap Bulan)** di `/admin`.

## Hasil QA Lokal (Stage 5)

| Gerbang | Hasil |
|---|---|
| Backend Jest (`--runInBand --detectOpenHandles`) | **33/33 suite lulus, 349/349 tes lulus** (termasuk `gate1_normalizer_di`, `startup_db`, `v111_data_expansion`, `v111a_monthly_automation`; 0 open handles, 0 external HTTP) |
| Backend ESLint (`npm run lint`) | **0 error** |
| CLI `runMonthlySocialExtract.js` (tanpa secret) | `SKIPPED: no social provider secret configured` (**exit 0**) |
| Dashboard TypeScript (`tsc --noEmit`) | **0 error** |
| Dashboard PWA Unit Tests (`scripts/pwa.test.mjs`) | **7/7 tes lulus** |
| Dashboard Production Build (`max-old-space-size=1024`) | **Lulus**, 28/28 halaman statis/SSG terbangun |
| Dashboard Security & Copy Scan (`scripts/scan.mjs`) | **0 temuan** (141 aset browser diperiksa) |

## Aktivasi Opsional GitHub Secrets (Plug-and-Play X Extractor)
Workflow `.github/workflows/selidiki-monthly-update.yml` tetap berjalan **HIJAU** tanpa API key X (otomatis melewati ekstraksi X dan tetap menjalankan sync feed legal + *recency decay*). Untuk mengaktifkan ekstraksi publik X otomatis setiap tanggal 5:
1. Pastikan secrets `SELIDIKI_API_URL` (`https://selidiki.id`) dan `SELIDIKI_INTERNAL_API_KEY` sudah terpasang di GitHub Repository Settings → Secrets and variables → Actions.
2. Tambahkan **salah satu** secret opsional: `TWITTERAPI_IO_KEY` (prioritas #1) atau `APIFY_TOKEN` (prioritas #2, kredit gratis $5/bulan).
3. Uji coba aman via **Actions → SELIDIKI Monthly Automation → Run workflow → `dry_run: true`**.
