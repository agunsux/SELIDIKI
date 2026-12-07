# SELIDIKI v1.6 — User Sign Up, Log In & Admin Panel (`admin@selidiki.id`)

## Ringkasan Perubahan
- **Skema SQLite (`backend/db/authSchema.js`):**
  - Tabel `users`: `id`, `email` (unik, lowercase/trim), `full_name`, `password_hash` (`scrypt$16384$8$1$<salt>$<hash>` via `crypto.scryptSync` + verifikasi `crypto.timingSafeEqual`), `role` (`'user'` | `'admin'`), `status` (`'active'` | `'suspended'`), `created_at`, `updated_at`, `last_login_at`.
  - Tabel `user_sessions`: `id`, `user_id` (FK `users.id` ON DELETE CASCADE), `token_hash` (SHA-256 unik), `expires_at`, `revoked_at`, `created_at`.
- **Bootstrap & Pengelolaan Admin Utama (`admin@selidiki.id`):**
  - `server.js` dan `AuthService.ensurePrimaryAdmin()` secara idempoten memastikan akun `admin@selidiki.id` selalu ada dengan `role = 'admin'` dan `status = 'active'`.
  - Di produksi, password awal dibaca dari `ADMIN_INITIAL_PASSWORD` pada `/var/www/selidiki/.env.production` (mode `600`) atau di-generate aman secara lokal di server tanpa dicetak ke log/frontend.
  - CLI aman untuk bootstrap/reset password admin:
    - Sinkronisasi dari env: `NODE_ENV=production node backend/scripts/manageAdminAccount.js --sync-env`
    - Set password baru via stdin (tanpa argumen CLI): `NODE_ENV=production node backend/scripts/manageAdminAccount.js --stdin`
- **Endpoint Auth & Admin (`backend/routes/authRoutes.js` & `backend/middleware/auth.js`):**
  - `POST /api/v1/auth/signup` — registrasi user baru (selalu `role = 'user'`, menolak duplikat email `409`, set cookie `selidiki_session` `HttpOnly; SameSite=Lax`, `Secure` di produksi).
  - `POST /api/v1/auth/login` — login email + password (user biasa & `admin@selidiki.id`), perbarui `last_login_at`, set cookie `selidiki_session`.
  - `POST /api/v1/auth/logout` — cabut sesi aktif di SQLite dan hapus cookie.
  - `GET /api/v1/auth/me` — kembalikan profil aman user aktif (tanpa `password_hash`) atau `401`.
  - `GET /api/v1/admin/users` & `PATCH /api/v1/admin/users/:id` — manajemen daftar user, ringkasan, ubah status (`active`/`suspended`) & role (`user`/`admin`) dengan proteksi `requireAdmin`. Akun utama `admin@selidiki.id` dilindungi dari downgrade/suspend dan sesi user yang ditangguhkan langsung dicabut.
  - Middleware `requireAdmin` kompatibel dengan sesi `admin@selidiki.id`, header `x-internal-api-key` (blog/WA monitor), maupun JWT admin (`mintAdminToken.js`).
- **Halaman Web & Admin Panel (`dashboard/`):**
  - `/signup`, `/login`, dan `/account` (`noindex, nofollow`, tidak masuk `sitemap.xml`, `robots.ts` disallow).
  - Navigasi header menampilkan status login, tombol **Masuk / Daftar**, tautan **Admin Panel** khusus admin, dan tombol **Keluar**.
  - `/admin` terintegrasi penuh untuk `admin@selidiki.id`: ringkasan sistem, WhatsApp Bot Monitor, tab/panel **Daftar Pengguna Terdaftar**, dan panel moderasi/blog (`/admin/blog`).
