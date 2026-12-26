# HANDOFF v1.13 — Commercial License Cleanup, Google Web Risk & IndexNow

## Ringkasan Perubahan
- **Pembersihan Lisensi Threat-Intel (`backend/services/threatFeedSyncService.js`, `backend/repositories/ThreatIntelRepository.js`):**
  - Menambahkan `FEED_LICENSE_REGISTRY` eksplisit (`commercialAllowed`, `licenseNote`).
  - **Commercial-Safe (Aktif Default):** `ojk_satgas_pasti`, `bappebti_illegal`, `phishtank` (Cisco Talos, gratis komersial dengan atribusi), `cert_pl_phishing` (CERT Polska/NASK Warning List, gratis termasuk komersial dengan atribusi), ditambah `verified_entities` (267 whitelist resmi BI/OJK), `community`, `curated_seed`, `social_public_x`.
  - **Non-Komersial (Dinonaktifkan Default — `SKIPPED_LICENSE`):** `openphish`, `urlhaus_abuse_ch`, `threatfox_abuse_ch`, `hagezi_tif`, `phishing_army`, `phishing_database`, `crypto_scam_domains`.
  - Menambah skrip idempoten `backend/scripts/purgeNonCommercialFeeds.js` (`npm run purge:noncommercial`, mendukung `--dry-run` & `--vacuum`) dengan proteksi keras untuk sumber resmi/komunitas/relasi laporan.
- **Google Safe Browsing → Google Web Risk Lookup API v1 (`urlShieldService.js`, `liveUrlVerifierService.js`):**
  - Menghapus seluruh referensi `safebrowsing.googleapis.com` dan `GOOGLE_SAFE_BROWSING_API_KEY` dari `backend/services/` dan `backend/.env.example`.
  - Menambah adapter `GET https://webrisk.googleapis.com/v1/uris:search` dengan header `X-Goog-Api-Key` (bukan key di URL), *graceful skip* bila `GOOGLE_WEB_RISK_API_KEY` kosong, cache `live_url_verifier_cache` (TTL 12 jam valid / 1 jam unavailable), serta `advisoryNotice` wajib di payload & UI (`quick-check.tsx`, `check-desk.tsx`).
- **Transparansi, SEO & GEO (`dashboard/`):**
  - Menyinkronkan `/metodologi`, `/radar`, `llms.txt`, `llms-full.txt`, dan `live-infographics.tsx` ke daftar sumber commercial-safe + Real-Time URL Shield.
  - Menjaga `/privacy` (klausul Android v1.10) dan `mobile/` tidak disentuh.
