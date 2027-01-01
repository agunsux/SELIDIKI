# HANDOFF — SELIDIKI v1.15

**Release Focus:** Meta 2026 WA Cost & Policy Shield, Telegram Bot Rp 0 Channel, Late-2026 Satgas PASTI Modus Rules, Linked Multi-Entity Scam Reports, Curated Scam Directory (`/laporan-terbaru`), and Admin Bulk Curated Importer.

## 1. Ringkasan Perubahan
- **WhatsApp Bot Meta-2026 Hardening (`backend/services/whatsappReplyService.js`, `botAssistantService.js`, `whatsappWebhookService.js`, `BotRepository.js`):**
  - **One-Reply Funnel:** 1 inbound message = maksimal 1 outbound reply.
  - **Policy Guardrail (Pasal 4.7):** Menolak ramah pertanyaan umum di luar cakupan cek penipuan + mengarahkan ke `https://selidiki.id/check`.
  - **Blokir Data Pribadi Sensitif:** Mendeteksi NIK 16-digit / kartu debit-kredit / KTP tanpa menyimpan atau menggemakan nilainya; mengarahkan cek rekening pra-transfer ke `https://selidiki.id/check`.
  - **Identitas Bot & Kontak Manusia:** Mencantumkan status bot otomatis serta tautan `/sanggah` dan `/privacy`.
  - **2-Tier Global Quota Guard (Rp 0):** Soft Cap 80% (`>= 760` dari `950`) menyisipkan CTA Web PWA / Telegram Rp 0; Hard Cap global dikunci `<= 950` pesan/bulan (`WHATSAPP_GLOBAL_MONTHLY_LIMIT`) agar tidak pernah menyentuh tarif Meta Rp 356,65/pesan.
- **Telegram Bot Rp 0 (`backend/services/telegramBotService.js`, `backend/routes/webhooks.js`):**
  - Mendukung `/start`, `/help`, `/cek <link/nomor/rekening/teks>`, serta pesan *forward* langsung menggunakan `UniversalSearchService` + `SocialEngineeringService` + `UrlShieldService`.
  - Verifikasi `X-Telegram-Bot-Api-Secret-Token` dan *graceful skip* (`503`) saat `TELEGRAM_BOT_TOKEN` belum diisi.
- **Pola Modus Akhir 2026 & Metadata OJK (`scamAnalyzerService.js`, `socialEngineeringService.js`, `ojk_satgas_pasti.json`):**
  - 5 aturan baru: `TASK_DRAMA_WALK_TO_EARN`, `FAKE_OJK_PROCESSING_CLAIM`, `FAKE_IPO_SHARE_ALLOCATION`, `FAKE_COOP_SHARIA_FIXED_RETURN`, `CORPORATE_BANKING_OTP_PHISHING`.
  - Metadata `curatedRelease` diperbarui merujuk `SP 20/21/22/STPASTI/XII/2026` tanpa menambahkan entitas fiktif.
- **Skema Aditif SQLite, Linked Multi-Entity Reporting & Curated Directory API:**
  - Kolom aditif idempoten di `entities` (`masked_value`, `case_group_id`, `moderation_status`, `curated_label`) dan `fraud_reports` (`case_group_id`, `linked_role`, `masked_value`, `evidence_summary`, `source_label`).
  - `POST /api/v1/reports` tetap backward-compatible OpenAPI v1 dan mendukung `linkedEntities[]` (maks 5 entitas terkait dengan `case_group_id` yang sama).
  - `GET /api/v1/public/scam-directory` dengan filter `type=all|bank_account|phone|url_domain|illegal_entity`, pencarian nomor penuh via keyed HMAC-SHA256, hanya menampilkan rilis regulator / laporan komunitas `APPROVED` dalam format tersamar (`0812-••••-8890`, `BCA •••• 4821`).
  - `POST /api/v1/admin/reports/bulk-import`, `backend/scripts/importCuratedScamReports.js`, dan template non-auto-import `backend/seeds/curated_scam_import_template.json`.
- **Dashboard (`dashboard/`):**
  - Halaman publik `/laporan-terbaru` + `ScamDirectoryBrowser` + SEO/GEO (`Dataset` + `BreadcrumbList`, `sitemap.ts`, `llms.txt`, `llms-full.txt`, nav/footer, `/radar`).
  - Upgrade form lapor `/lapor` (`intake.tsx`) dengan blok 1-klik entitas terkait.
  - Panel admin `/admin`: monitor kuota WA Meta 2026 & kesiapan Telegram Rp 0 + `BulkImportPanel`.
  - `dashboard/scripts/scan.mjs`: allowlist `NEXT_PUBLIC_TELEGRAM_BOT_USERNAME`.

## 2. Env Opsional Baru (`backend/.env.example`)
- `WHATSAPP_GLOBAL_MONTHLY_LIMIT=950` (hard cap global dikunci `<= 950`)
- `TELEGRAM_BOT_TOKEN=`
- `TELEGRAM_WEBHOOK_SECRET=`
- `NEXT_PUBLIC_TELEGRAM_BOT_USERNAME=`

## 3. Verifikasi
- Backend ESLint: 0 error (strict DI).
- Backend Jest (`--runInBand --detectOpenHandles`): 38/38 suite lulus (termasuk `v115_meta_wa_telegram_and_scam_directory.test.js`).
- Dashboard `tsc --noEmit`, `next build` (`APP_BASE_URL=https://selidiki.id`), dan `scan.mjs`: 0 temuan di seluruh aset browser.
- `mobile/` dan `.kilo/`: 0 perubahan.
- Zero non-commercial feed reactivation (OpenPhish, URLhaus, ThreatFox, Google Safe Browsing tetap nonaktif).
