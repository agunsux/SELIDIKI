# HANDOFF — SELIDIKI v1.14: Pre-Transaction, QRIS Inspector, Verified Seller Badge & Social-Engineering Shield (Rp 0)

## Ringkasan Perubahan
- **Social Engineering Explainer (`backend/services/socialEngineeringService.js`)**
  - Deteksi 6 taktik rekayasa sosial Indonesia: Urgensi Palsu, Permintaan Kredensial (OTP/PIN/CVV/call forwarding), Pencatutan Otoritas/Kloning Merek, Lampiran/Instalasi `.APK`, Iming-iming Komisi/Tugas Berbayar, dan Pengalihan Transfer Non-Rekber.
  - Terintegrasi ke `scamAnalyzerService.js` (dengan rule baru `PAID_TASK_COMMISSION_SCAM`) dan `universalSearchService.js` (`tactics[]`, `nextSteps[]`, dan `officialEscalationLinks` ke **IASC OJK** & **CekRekening.id** saat skor >= 40).
- **Cek Pra-Transfer Terpadu & Adapter Validasi Rekening Netral (`POST /api/v1/check/pre-transfer`)**
  - `backend/services/accountValidationService.js`: *graceful skip* Rp 0 bila `ACCOUNT_VALIDATION_PROVIDER` / `ACCOUNT_VALIDATION_API_KEY` kosong (`status: 'not_configured'`), cache SQLite keyed HMAC (`bank_validation_cache`), dan mismatch nama selalu disajikan sebagai **sinyal netral**.
  - `backend/services/preTransferCheckService.js`: memeriksa kombinasi Bank BI-FAST + Nomor Rekening + HP opsional + `verified_sellers` + analisis `contextNote`.
- **Verified Seller Badge (`verified_sellers`, `/v/[slug]`, `/verifikasi-penjual`, moderasi `/admin`)**
  - Migrasi idempoten `verified_sellers` (0 PII mentah, 0 KTP/NIK, nomor HP & rekening di-hash HMAC-SHA256 & tersamar).
  - Endpoint: `GET /api/v1/public/sellers/:slug` (hanya `verified`), `POST /api/v1/public/sellers/apply`, `GET /api/v1/admin/sellers`, `PATCH /api/v1/admin/sellers/:id/status` (audit trail `moderation_audit_logs`).
  - `/v/[slug]` menampilkan profil `verified_sellers` lengkap dengan QR Code SVG lokal (unduh + bagikan ke WhatsApp) dan fallback redirect kompatibel ke `/toko/[slug]` untuk merchant lama.
- **QR/QRIS Inspector 100% Client-Side (Rp 0)**
  - `dashboard/lib/qris-parser.ts`: parser EMVCo TLV + verifier CRC-16/CCITT-FALSE murni TypeScript (0 dependensi server, 0 upload gambar).
  - `dashboard/components/qris-scanner-panel.tsx`: dekode via `BarcodeDetector` bawaan + fallback `jsqr` di browser.
- **Radar Tren 7 Hari, Lapor 1-Langkah & Waitlist *SELIDIKI Keluarga***
  - `RadarRepository` & `/api/v1/radar`: blok `weeklyTrends` agregat anonim 7 hari dengan fallback rapi untuk volume rendah.
  - `POST /api/v1/waitlist`: kolom aditif `device_count` dan opsi `keluarga_tahunan`, `pro_individu`, `verified_seller_pro`.
  - `/pricing`: kartu uji minat pre-order **SELIDIKI Keluarga**.
  - `Intake` (`/lapor`): form 1-langkah ringkas + tombol dikte suara `id-ID`.
  - SEO/GEO: `/verifikasi-penjual` ditambahkan ke `sitemap.ts`, `llms.txt`, dan `llms-full.txt` diperbarui.

## Environment Opsional Baru (Rp 0 jika kosong)
- `ACCOUNT_VALIDATION_PROVIDER=`
- `ACCOUNT_VALIDATION_API_KEY=`
- `ACCOUNT_VALIDATION_API_URL=https://use.api.co.id/validation/indonesia-bank-account`
- `ACCOUNT_VALIDATION_TIMEOUT_MS=4000`
