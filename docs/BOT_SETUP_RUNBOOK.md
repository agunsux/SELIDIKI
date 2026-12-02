# Panduan Aktivasi Bot Telegram & WhatsApp Cloud API SELIDIKI (5 Menit)

SELIDIKI v1.2 menggunakan arsitektur **webhook-only ("2 Pintu, 1 Otak")** yang ramah terhadap fitur `auto_stop_machines = "suspend"` di Fly.io tanpa proses *long-polling* di latar belakang.

Kedua kanal bersifat **opsional**: jika token belum dipasang, backend tetap menyala normal dan menonaktifkan kanal tersebut secara aman (`HTTP 503 BOT_CHANNEL_DISABLED`).

---

## 1. Aktivasi Bot Telegram (Gratis / Rp0)

1. Buka Telegram dan cari **`@BotFather`**.
2. Jalankan `/newbot`, beri nama tampilan (misalnya `SELIDIKI Check Bot`) dan username berakhiran `bot` (misalnya `selidiki_check_bot`).
3. Simpan **Bot Token** dari `@BotFather` (jangan pernah unggah ke Git).
4. Buat secret token acak minimal 32 karakter (contoh via Node.js):
   ```bash
   node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
   ```
5. Pasang secret di Fly.io:
   ```bash
   fly secrets set \
     PUBLIC_SITE_URL="https://selidiki-check.vercel.app" \
     TELEGRAM_BOT_TOKEN="<TOKEN_DARI_BOTFATHER>" \
     TELEGRAM_WEBHOOK_SECRET="<SECRET_ACAK_MIN_16_CHAR>" \
     TELEGRAM_MONTHLY_LIMIT="100"
   ```
6. Setelah backend ter-deploy, daftarkan webhook ke Telegram cukup 1 perintah dari lokal (script tidak pernah mencetak token):
   ```bash
   TELEGRAM_BOT_TOKEN="<TOKEN_DARI_BOTFATHER>" \
   TELEGRAM_WEBHOOK_SECRET="<SECRET_ACAK_MIN_16_CHAR>" \
   API_PUBLIC_URL="https://selidiki-api-id.fly.dev" \
   node backend/scripts/setupTelegramWebhook.js
   ```
7. Uji langsung dengan mengirim `/start`, `081234567890`, `BCA 1234567890`, atau *forward* contoh chat ke bot Telegram Anda.

---

## 2. Aktivasi WhatsApp Cloud API (Meta Developers)

1. Masuk ke [Meta for Developers](https://developers.facebook.com/), buat aplikasi tipe **Business**, lalu tambahkan produk **WhatsApp**.
2. Catat 4 nilai berikut:
   - **Access Token** (System User Permanent Token untuk produksi) -> `WHATSAPP_ACCESS_TOKEN`
   - **Phone Number ID** (dari menu *WhatsApp > API Setup*) -> `WHATSAPP_PHONE_NUMBER_ID`
   - **App Secret** (dari menu *App Settings > Basic*) -> `WHATSAPP_APP_SECRET`
   - **Verify Token** (string acak buatan Anda sendiri) -> `WHATSAPP_VERIFY_TOKEN`
3. Pasang seluruh secret ke Fly.io (semua 4 nilai wajib diisi bersamaan agar verifikasi HMAC-SHA256 aktif):
   ```bash
   fly secrets set \
     PUBLIC_SITE_URL="https://selidiki-check.vercel.app" \
     WHATSAPP_ACCESS_TOKEN="<META_ACCESS_TOKEN>" \
     WHATSAPP_PHONE_NUMBER_ID="<PHONE_NUMBER_ID>" \
     WHATSAPP_VERIFY_TOKEN="<VERIFY_TOKEN_ACAK>" \
     WHATSAPP_APP_SECRET="<META_APP_SECRET>" \
     WHATSAPP_FREE_MONTHLY_LIMIT="5"
   ```
4. Di dashboard Meta Developers (*WhatsApp > Configuration > Webhook*):
   - **Callback URL:** `https://selidiki-api-id.fly.dev/api/v1/webhooks/whatsapp`
   - **Verify Token:** isi sama persis dengan `WHATSAPP_VERIFY_TOKEN`
   - Klik **Verify and Save**, lalu aktifkan langganan (**Subscribe**) pada field **`messages`**.
5. *Catatan kuota:* `WHATSAPP_FREE_MONTHLY_LIMIT=5` melindungi kuota gratis Meta (1.000 *service conversation* per bulan). Pengguna yang melewati kuota otomatis diarahkan ke web gratis `/check` dan halaman `/developers`.

---

## 3. Menampilkan Tombol Bot di Web PWA (Vercel — Server-Only)

Di Vercel Dashboard (*Project Settings > Environment Variables* untuk `dashboard/`), tambahkan variabel **server-only** (jangan gunakan prefiks `NEXT_PUBLIC_`):

- `SELIDIKI_TELEGRAM_BOT_URL` = `https://t.me/selidiki_check_bot`
- `SELIDIKI_WHATSAPP_BOT_URL` = `https://wa.me/628xxxxxxxxxx`

Jika salah satu atau keduanya dikosongkan, strip **"Cek Cepat via Bot"** di `/` dan `/check` otomatis disembunyikan sehingga tidak ada tautan rusak.

---

## 4. Verifikasi Cepat & Privasi UU PDP

1. Buka `GET https://selidiki-api-id.fly.dev/health` dan pastikan:
   - `"telegramBotEnabled": true`
   - `"whatsappBotEnabled": true`
2. Masuk ke `/admin` -> Tab **Metrik & Audit 90 Hari** untuk memantau kartu **Cek via Bot Bulan Ini** (total, Telegram, WhatsApp, dan kuota tercapai).
3. **Kepatuhan UU PDP:** ID pengguna Telegram dan nomor WhatsApp pengirim tidak pernah disimpan mentah ke database maupun log — sistem hanya menyimpan digest HMAC-SHA256 (`sender_hash`) menggunakan `ENTITY_HMAC_SECRET`.
