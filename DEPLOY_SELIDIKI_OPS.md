# DEPLOY_SELIDIKI_OPS.md — Panduan Operasional VPS SELIDIKI v1.3 Beta Rp 0

Dokumen ini merangkum arsitektur runtime, prosedur deploy, pemeliharaan aman, dan aktivasi kanal opsional untuk **SELIDIKI v1.3 Beta Rp 0** pada VPS bersama (`139.190.110.49`) tanpa mengganggu aplikasi live lain (`shinerva`, `shinerva-com`, `tikum-app`, `salmo-web`).

## 1. Topologi & Isolasi Resource VPS

- **Direktori Aplikasi:** `/var/www/selidiki` (milik `agunsux:agunsux`)
- **Database SQLite (WAL):** `/var/www/selidiki/data/selidiki.db` (direktori `chmod 750`)
- **Konfigurasi Lingkungan:** `/var/www/selidiki/.env.production` (`chmod 600`, tidak pernah di-commit ke Git)
- **Proses PM2:** 1 proses tunggal bernama `selidiki-app` (`ecosystem.config.cjs`, `script: ./server.js`)
- **Bind Lokal:** `127.0.0.1:3004` (terisolasi dari port 3000/3001/3002/3003/8081 milik aplikasi lain)
- **Batas Memori Runtime:** `max_memory_restart: '300M'`, `NODE_OPTIONS="--max-old-space-size=320"`
- **Cron VPS:** **0 entri** (`ENABLE_CRON=false`) — sinkronisasi data publik dijalankan lewat GitHub Actions.

## 2. Daftar Variabel Lingkungan (`/var/www/selidiki/.env.production`)

> **Keamanan:** Jangan pernah menuliskan nilai secret asli ke dokumentasi, log, atau repositori Git.

### Wajib (Aktif di Produksi)
| Nama Variabel | Fungsi |
| --- | --- |
| `NODE_ENV` | `production` |
| `HOST` | `127.0.0.1` |
| `PORT` | `3004` |
| `TRUST_PROXY` | `1` (agar IP klien dari Caddy diteruskan ke rate limiter & quota guard) |
| `ENABLE_CRON` | `false` (nol cron pada VPS) |
| `MONETIZATION_ENABLED` | `false` (mode Public Beta gratis + waitlist) |
| `SQLITE_PATH` | `/var/www/selidiki/data/selidiki.db` |
| `SELIDIKI_API_BASE_URL` | `http://127.0.0.1:3004` |
| `CORS_ORIGIN` | `http://127.0.0.1:3004,https://selidiki.id` |
| `PUBLIC_SITE_URL` | `https://selidiki.id` |
| `APP_BASE_URL` | `https://selidiki.id` |
| `ENTITY_HMAC_SECRET` | Secret 64-hex (minimal 32 karakter) untuk hash HMAC-SHA256 — **jangan ganti tanpa rencana migrasi hash** |
| `HASH_SALT` | Secret acak 64-hex |
| `JWT_SECRET` | Secret acak 64-hex |
| `SELIDIKI_INTERNAL_API_KEY` | Kunci internal baru untuk BFF Next.js & `POST /api/v1/internal/seed-sync` |
| `PILOT_API_KEYS` | Berisi nilai `SELIDIKI_INTERNAL_API_KEY` (dan kunci partner pilot bila ada, dipisah koma) |
| `PUBLIC_DAILY_QUOTA_MAX` | Batas kuota harian per aktor/IP tersamar (default `500`) |
| `BOT_DAILY_QUOTA_MAX` | Batas kuota harian per pengguna bot (default `25`) |

### Opsional (Kosongkan Hingga Siap Diaktifkan)
| Nama Variabel | Fungsi |
| --- | --- |
| `WHATSAPP_ACCESS_TOKEN` | Token akses Meta WhatsApp Cloud API |
| `WHATSAPP_PHONE_NUMBER_ID` | Phone Number ID Meta WhatsApp Cloud API |
| `WHATSAPP_VERIFY_TOKEN` | Token verifikasi challenge webhook `GET /api/v1/webhooks/whatsapp` |
| `WHATSAPP_APP_SECRET` | App Secret Meta untuk verifikasi HMAC `X-Hub-Signature-256` |
| `NEXT_PUBLIC_WA_BOT_NUMBER` | Nomor WhatsApp bot publik (contoh: `6281234567890`) — otomatis menampilkan tombol CTA WA di beranda |
| `WHATSAPP_FREE_MONTHLY_LIMIT` | Kuota gratis bulanan per pengguna WA (default `5`) |
| `TELEGRAM_BOT_TOKEN` | Token BotFather Telegram |
| `TELEGRAM_WEBHOOK_SECRET` | Secret header `X-Telegram-Bot-Api-Secret-Token` |
| `SELIDIKI_TELEGRAM_BOT_URL` | Tautan publik `https://t.me/...` untuk strip bot di web |

## 3. Prosedur Update & Deploy Aman (Zero Downtime App Lain)

```bash
cd /var/www/selidiki
git fetch origin main
git checkout main
git pull --ff-only origin main
npm ci
NODE_OPTIONS="--max-old-space-size=1024" npm run build --workspace dashboard
pm2 reload selidiki-app --update-env || pm2 start ecosystem.config.cjs --env production
pm2 save
```

Verifikasi segera setelah deploy:
```bash
curl -fsS http://127.0.0.1:3004/health
curl -fsS -I http://127.0.0.1:3004/
curl -fsS -I http://127.0.0.1:3004/radar
curl -fsS -I http://127.0.0.1:3004/pricing
curl -fsS -I http://127.0.0.1:3004/privacy
pm2 list
```

## 4. Aktivasi Domain `selidiki.id` di Caddy

Snippet siap pakai sudah disiapkan di `/etc/caddy/selidiki.caddy.ready` tanpa mengubah `/etc/caddy/Caddyfile` yang sedang live.
Setelah DNS record A untuk `selidiki.id` (dan opsional `www.selidiki.id`) mengarah ke `139.190.110.49`:

```bash
sudo sh -c 'cat /etc/caddy/selidiki.caddy.ready >> /etc/caddy/Caddyfile' && sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy
```

> Catatan keamanan log: pastikan access log reverse proxy tidak mencatat query string `hub.verify_token` pada endpoint `GET /api/v1/webhooks/whatsapp`.

## 5. Sinkronisasi Data via GitHub Actions (Nol Cron VPS)

1. Buka GitHub Repository Settings → **Secrets and variables** → **Actions**.
2. Tambahkan dua Repository Secrets:
   - `SELIDIKI_API_URL`: `https://selidiki.id` (setelah Caddy aktif)
   - `SELIDIKI_INTERNAL_API_KEY`: samakan dengan nilai pada `/var/www/selidiki/.env.production`
3. Workflow `.github/workflows/selidiki-data-sync.yml` berjalan otomatis setiap hari pukul `02:00 UTC` (`09:00 WIB`) atau manual melalui **Run workflow**.

## 6. Backup SQLite WAL Aman

Gunakan perintah backup online SQLite agar konsisten saat WAL aktif:
```bash
sqlite3 /var/www/selidiki/data/selidiki.db ".backup '/var/www/selidiki/data/selidiki.backup.db'"
```
