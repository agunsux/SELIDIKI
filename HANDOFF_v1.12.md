# HANDOFF v1.12 — Zero-Cost Real-Time URL Shield

## Ringkasan Perubahan
- **SSRF-Safe Unshorten & Redirect Resolver (`backend/services/urlShieldService.js`):**
  - Mendeteksi pemendek tautan umum (`bit.ly`, `s.id`, `tinyurl.com`, `t.co`, `rb.gy`, `cutt.ly`, `shorturl.at`, `rebrand.ly`, `is.gd`, `linktr.ee`, `s.shopee.co.id`, dll.).
  - Mengikuti redirect manual (`redirect: 'manual'`, maks `4` hop, timeout ≤ `3s` per hop, total ≤ `5s`) dengan resolusi DNS dan blokir IP privat/loopback/link-local/metadata (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `0.0.0.0/8`, `::1`, `fc00::/7`, `fe80::/10`, IPv4-mapped IPv6) di awal maupun setiap hop.
  - Melakukan cek ulang otomatis URL/domain tujuan akhir ke DB lokal threat-intel & whitelist/impersonation (267 entitas resmi BI/OJK).
- **RDAP Domain Age Lookup (`rdap.pandi.id` untuk `.id` + `rdap.org` global):**
  - `< 14` hari: `+20` (`DOMAIN_VERY_NEW`, peringatan objektif)
  - `14–30` hari: `+12` (`DOMAIN_NEW`)
  - `31–90` hari: `+5` (`DOMAIN_RECENT`)
  - `> 90` hari: `0` penalti (status tetap netral *"Belum ada laporan tercatat — tetap waspada"*).
- **Adapter Opsional Rp 0 (Graceful Skip bila key kosong):**
  - Google Safe Browsing v4 (`GOOGLE_SAFE_BROWSING_API_KEY`)
  - URLScan.io read-only domain search (`domain:<hostname>` saja — **tidak pernah** submit URL mentah pengguna; aktif lewat `URLSCAN_API_KEY` atau `ENABLE_URLSCAN_DOMAIN_SEARCH=true`).
- **Cache Persisten SQLite (`live_url_verifier_cache`):**
  - Kolom aditif `payload_json` di `backend/db/regulatorySchema.js` + pruning baris expired & cap `5000` baris di `backend/repositories/LiveUrlVerifierRepository.js`.
  - TTL: RDAP `7 hari`, unshorten & GSB/URLScan `12 jam`, unavailable `1 jam`.
- **Dashboard (`dashboard/`):**
  - Menambah tipe opsional `urlShield?: UrlShieldInfo` di `dashboard/lib/contracts.ts` dan badge ringkas (tujuan akhir tautan pendek, umur domain, chip verifikasi real-time) di `quick-check.tsx` dan `check-desk.tsx`.
  - `mobile/` tidak diubah sama sekali.

## Env Opsional (`.env.example`)
- `ENABLE_REALTIME_URL_SHIELD=true`
- `GOOGLE_SAFE_BROWSING_API_KEY=` (opsional, gratis)
- `URLSCAN_API_KEY=` (opsional, gratis)
- `ENABLE_URLSCAN_DOMAIN_SEARCH=false`
