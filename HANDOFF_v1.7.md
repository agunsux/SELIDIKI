# SELIDIKI v1.7 — SEO Page-1, GEO (AI Search) & Compliant Threat-Intel Expansion

## Ringkasan Perubahan
1. **Ekspansi Data Publik Legal Rp 0 (Zero Competitor Scraping):**
   - **Data Lokal & Resmi Indonesia (`indonesia_local`):**
     - `backend/seeds/ojk_satgas_pasti.json` diperluas menjadi **80 entitas terkurasi** (`pinjol_ilegal`, `investasi_ilegal`, `gadai_ilegal`) lengkap dengan `slug`, `aliases`, `authority`, `status`, `risk_summary`, dan `source_reference`.
     - Endpoint publik ter-cache: `GET /api/v1/public/ojk-entities` dan `GET /api/v1/public/ojk-entities/:slug` (`backend/services/ojkDirectoryService.js`).
   - **Indikator Ancaman Global (`global_threat_intel`):**
     - `backend/services/threatFeedSyncService.js` menambahkan 3 sumber legal terbuka baru (`threatfox_abuse_ch` + mirror Malware-Filter, `phishing_database`, dan `crypto_scam_domains` MetaMask/ScamSniffer) dengan cap aman per sumber agar SQLite tetap ramping (`< 120 MB`).
   - **Transparansi & Pemisahan Cakupan (`GET /api/v1/stats/public`):**
     - Menambahkan field `by_scope.indonesia_local` vs `by_scope.global_threat_intel` serta `scope` per sumber pada `by_source` di `ThreatIntelRepository`, homepage `LiveInfographics`, dan `/radar`.
2. **Programmatic SEO & Halaman Otoritas:**
   - Direktori resmi `/pinjol-ilegal` dan `/pinjol-ilegal/[slug]` dengan format *Answer-First*, filter kategori, tabel fakta, langkah darurat OJK 157, serta JSON-LD `Dataset`, `Article`, `FAQPage`, dan `BreadcrumbList`.
   - Ensiklopedia `/modus` dan `/modus/[slug]` (8 pola modus utama Indonesia dengan tabel ciri-ciri sintetis, langkah darurat, dan simulasi uji cepat).
   - Halaman `/metodologi` yang memaparkan *Risk Accumulation*, *Velocity Scoring*, *Community Confidence*, pemisahan data lokal vs global, dan kepatuhan **UU PDP No. 27/2022**.
   - `/check?q=...` mendukung pre-fill kueri dari `SearchAction` Google dan tautan internal.
3. **GEO (AI Search), RSS, Sitemap & IndexNow:**
   - `/llms.txt` dan `/llms-full.txt` (`text/plain; charset=utf-8`) menyajikan rujukan terstruktur untuk Gemini, ChatGPT, dan Perplexity dengan angka live terpisah.
   - `/feed.xml` (RSS 2.0) untuk artikel blog terbit.
   - `robots.ts` mengizinkan crawler pencarian & AI (`Googlebot`, `Bingbot`, `OAI-SearchBot`, `ChatGPT-User`, `GPTBot`, `Google-Extended`, `PerplexityBot`, `ClaudeBot`) sambil memblokir rute privat (`/admin`, `/api/`, `/login`, `/signup`, `/account`).
   - `sitemap.ts` dinamis mencakup seluruh halaman inti, `/pinjol-ilegal/*`, `/modus/*`, dan `/blog/*` yang sudah terbit.
   - Utilitas IndexNow (`backend/utils/indexNow.js`, `npm run seo:indexnow`, dan verifikasi key `/{INDEXNOW_KEY}.txt` di `server.js`) serta kartu **SEO & GEO Readiness** di `/admin`.
