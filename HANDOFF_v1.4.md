# SELIDIKI v1.4 — Free Threat-Intel Ingestion Hub & Homepage Live Data Infographics Handoff

**Status:** Siap & Terverifikasi (Stage 1–5), di atas baseline v1.3 (`920f5f7`).

## 1. Ringkasan Perubahan Arsitektur v1.4

1. **Skema SQLite WAL Aditif (Menggunakan Ulang `entities`):**
   - Menambahkan kolom aditif pada tabel `entities`: `source_type`, `source_name`, `normalized_name`, `normalized_domain`, `external_ref`, `last_seen_at`, disertai 5 index SQLite cepat (`idx_entities_normalized_domain`, `idx_entities_normalized_name`, `idx_entities_source_name`, `idx_entities_primary_category`, `idx_entities_type_source`) untuk lookup < 20 ms.
   - Menambahkan tabel audit `sync_runs` untuk mencatat riwayat sinkronisasi per sumber (`status`, `records_fetched`, `records_ingested`, `records_updated`, `records_skipped`, `duration_ms`, `started_at`, `finished_at`).
2. **Mesin Ingest Threat-Intel Gratis Rp 0 (`backend/services/threatFeedSyncService.js` + `backend/repositories/ThreatIntelRepository.js`):**
   - **URLhaus (`urlhaus_abuse_ch`):** Mendukung CSV resmi `abuse.ch` (termasuk `URLHAUS_AUTH_KEY` opsional) dengan *automatic fallback* ke mirror publik resmi URLhaus (`malware-filter.gitlab.io/malware-filter/urlhaus-filter-online.txt` & `curbengh.github.io`), memprioritaskan tautan `.apk` (`phishing_apk`) dan batas aktif aman `URLHAUS_MAX_ITEMS` (default `15000`).
   - **OpenPhish (`openphish`):** Menarik dari `raw.githubusercontent.com/openphish/public_feed/refs/heads/main/feed.txt` (fallback `openphish.com/feed.txt`), kategori `phishing_url`.
   - **PhishTank (`phishtank`):** Menarik `data.phishtank.com/data/online-valid.csv.gz` dengan header `User-Agent` valid + dukungan opsional `PHISHTANK_APP_KEY`, gunzip lokal, dan *graceful skip* saat `403`/`429`/timeout tanpa menggagalkan sumber lain (`PHISHTANK_MAX_ITEMS` default `15000`).
   - **OJK Satgas PASTI (`ojk_satgas_pasti`):** Dataset terkurasi `backend/seeds/ojk_satgas_pasti.json` berisi entitas resmi pinjol ilegal, investasi ilegal, dan pergadaian ilegal yang dihentikan OJK Satgas PASTI, lengkap dengan CLI importer `npm run import:ojk` untuk file CSV, JSON, maupun teks hasil ekstraksi PDF rilis baru OJK.
   - **CLI & CI Sync (Nol Cron di VPS):** `npm run sync:feeds` untuk eksekusi on-demand / deploy, dan `.github/workflows/selidiki-data-sync.yml` (`schedule` harian + `workflow_dispatch`) untuk memicu sinkronisasi via `POST /api/v1/internal/seed-sync` (`mode: 'feeds'`).
3. **API Statistik Publik Riil & Pencarian Universal:**
   - `GET /api/v1/stats/public` (cached 60 detik di memori + `Cache-Control: public, s-maxage=60, stale-while-revalidate=300`) dan BFF `/api/selidiki/stats/public`: mengembalikan 100% angka riil SQLite (`total_indicators`, `total_community_reports`, `by_type`, `by_source`, `top_categories`, `last_updated_at`).
   - `POST /api/v1/search/universal` dan BFF `/api/selidiki/search/universal`: 1 kotak cari yang otomatis mendeteksi dan mencocokkan **URL/domain**, **nama pinjol/investasi/gadai ilegal OJK** (exact & partial match), **nomor HP**, **rekening bank/e-wallet**, serta **cuplikan chat** dengan atribusi sumber transparan dan bahasa risiko netral (*"Belum ada laporan tercatat — tetap waspada"* jika tidak ditemukan).
4. **Homepage Pusat Pencarian & Infografis Data Live (`dashboard/app/page.tsx`):**
   - Hero Universal Search Hub dengan input teks, tombol Suara Browser `id-ID`, tombol contoh cek cepat, live counter strip dari SQLite, dan hasil pencarian inline seketika.
   - Section **"Transparansi Database SELIDIKI"** (`dashboard/components/live-infographics.tsx`): 5 KPI Stat Cards + Pure SVG Donut Proporsi Sumber Data + Horizontal Bar Distribusi Kategori Ancaman (0 library grafik berat, 0 angka hardcode) + Trust & Action Strip UU PDP.

## 2. Perintah Operasional Singkat

- Sinkronisasi manual seluruh feed gratis di VPS:
  ```bash
  cd /var/www/selidiki && npm run sync:feeds
  ```
- Impor rilis baru OJK Satgas PASTI (CSV / JSON / TXT):
  ```bash
  cd /var/www/selidiki && npm run import:ojk -- --file ./rilis_ojk.csv --category pinjol_ilegal --release "2026-12"
  ```
- Cek statistik live publik:
  ```bash
  curl -fsS http://127.0.0.1:3004/api/v1/stats/public
  ```
