# SELIDIKI v1.5 — Blog & Jadwal

## Rilis editorial

- Paket `backend/seeds/blog_caturwulan_1.json`: 18 artikel penuh; sumber di `backend/seeds/blog-editorial/`. Regenerasi dengan `node backend/scripts/buildBlogSeed.js` dan jalankan pengujian sebelum commit.
- Artikel pembuka berstatus `published`, `published_at: 2026-12-07T01:00:00.000Z`. Terlihat segera setelah release karena status editorialnya `published`. Tujuh belas artikel lanjutan dijadwalkan setiap Senin 08.00 WIB, 14 Desember 2026 sampai 5 April 2027.
- `/blog`, `/blog/[slug]` dan `/sitemap.xml` dibaca saat request. `Article`, `FAQPage` dan `BreadcrumbList` tidak menjamin tampilan khusus atau peringkat mesin pencari. Markdown hanya mengizinkan subset yang dirender sebagai elemen React; HTML mentah tidak dijalankan.

## Operasi

1. Di `/var/www/selidiki`, jalankan `git pull --ff-only origin main`. Periksa perubahan lockfile sebelum memutuskan `npm ci`.
2. Build dengan `NODE_OPTIONS="--max-old-space-size=1024" npm run build --workspace dashboard`.
3. Jalankan `NODE_ENV=production SQLITE_PATH=/var/www/selidiki/data/selidiki.db npm run seed:blog`. CLI memuat `.env.production` dan gagal jika jalur SQLite produksi tidak disetel. Pastikan DB tetap `600`. Seed biasa tidak menimpa perubahan editorial; `-- --force` menyelaraskan ulang konten/jadwal/status seed dan hanya boleh dipakai atas permintaan eksplisit.
4. Reload hanya `pm2 reload selidiki-app`, lalu `pm2 save`. Jangan mengubah Caddy, jadwal cron VPS, atau proses lain. `ENABLE_CRON=false` tetap berlaku.
5. Validasi status `/blog`, detail perdana (200), detail masa depan (404), `/sitemap.xml`, `/robots.txt`, serta login `/admin/blog` (200, noindex). Bandingkan PID dan counter restart proses lain dengan baseline.

## Admin dan scheduler

- Buka `/admin/blog`, atau pilih **Blog & Jadwal** dari panel moderasi. Gunakan `ADMIN_API_KEY` server bila disetel, jika tidak gunakan kunci internal. Login moderasi lama tetap terpisah. Sesi editorial bertanda tangan, `HttpOnly`, `Secure`, `SameSite=Lax`, kedaluwarsa setelah empat jam. Logout menghapus cookie browser; perubahan kunci membatalkan sesi lama yang ditandatangani kunci tersebut. Gunakan kunci berentropi tinggi dan jangan menyalinnya ke konfigurasi browser atau log.
- BFF memvalidasi sesi dan Origin untuk mutasi; `APP_BASE_URL` harus sama dengan origin publik. Backend memerlukan header `x-internal-api-key`. Admin dapat melihat/menyunting draft melalui BFF saja. Gunakan area pratinjau untuk meninjau isi sebelum mengubah status.
- GitHub Actions `selidiki-blog-publish.yml`: `5 1 * * *` (08.05 WIB), plus `workflow_dispatch`. Membutuhkan Secrets `SELIDIKI_API_URL` (HTTPS) dan `SELIDIKI_INTERNAL_API_KEY`.
- Query publik menganggap artikel `scheduled` yang sudah jatuh tempo sebagai terbit, terlepas dari throttle persisten. Workflow dan lazy write yang sukses memperbarui status serta mencatat log dalam satu transaksi. Detail dan sitemap tidak di-cache; konsumen yang menyimpan respons daftar publik mungkin melihat versi sebelumnya sesuai header cache.
- Pengujian: `npm test --workspace backend -- --runInBand --detectOpenHandles`, `npm run lint --workspace backend` (termasuk DI blog), `npm exec --workspace dashboard -- tsc --noEmit`, `npm run build --workspace dashboard`, dan `npm run scan --workspace dashboard`.