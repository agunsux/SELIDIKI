# SELIDIKI v1.8 — handoff (8 Desember 2026)

Basis: `0e35e0c` (v1.7.1). Kandidat rilis; **belum dideploy**.

## Data yang dikemas

| Seed | Jumlah dalam repo | Cakupan |
| --- | ---: | --- |
| `ojk_legal_pindar.json` | 94 | Direktori LPBBTI posisi 14 Agustus 2026 |
| `ojk_legal_crypto.json` | 28 | Pedagang aset keuangan digital posisi 22 September 2026; bukan daftar bursa/kliring/kustodian |
| `indonesia_banks.json` | 104 | Subset bank dari peserta BI-FAST posisi 24 September 2026; bukan daftar lengkap bank berizin. BIC berbeda dari kode transfer; kode/domain terisi hanya untuk 10 bank. |
| `ojk_satgas_pasti.json` | 109 nama, 65 indikator URL terpisah | Nama lama dipertahankan; 32 nama gadai unik ditambah dari dua lampiran. URL berasal dari bagian pinjol/investasi pada lampiran Oktober 2026. |
| `bappebti_illegal.json` | 126 indikator URL | Subset terdeduplikasi dan dapat direpresentasikan dari lampiran rilis 23 Mei 2025, bukan seluruh 225 pemblokiran yang diumumkan. |

Angka ini adalah hitungan seed, bukan jumlah database live atau status terkini. Referensi whitelist diwariskan dari snapshot ke setiap baris API; data penindakan baru menyimpan referensi per entri. Jangan memperluas cakupan rilis: link platform bersama, bagian impersonasi/pinjaman pribadi, URL dengan query/fragmen yang lookup tidak pertahankan, dan path terlalu panjang tidak diklasifikasikan sebagai pemblokiran platform. Nama lama dengan referensi portal umum tidak diaudit ulang satu per satu. SHA-256 PDF yang digunakan: Pindar `0bb4beadfd0f29cf0871336f03c567fde6672d59e525ff24ca9fb40603631d99`, kripto `199e0dbb228c298481dc5f5a8b01d77c79ffbe074b312840d89dbbb6e5d4fda5`, BI `0f49be692bc7d881ad65409bdfd1e7bc16805c66c88d9548a4d0a2f6d1f0e4d5`, Bappebti `fd5d4c96a10c1fadd3506bf61f7b3e601be9f6a2450b29761c37062cc21ad7f3`.

## Kontrak dan operasi

- GET `/api/v1/public/verified-entities` (`category`, `q`, `limit`, `offset`), `/api/v1/public/banks`, dan `/api/v1/mobile/bootstrap-meta` adalah read-only. `regulatory_whitelist` tidak ditambahkan ke hitungan indikator ancaman. `/pinjol-legal` menampilkan tanggal snapshot dan rujukan; `/privasi` mengalihkan permanen ke `/privacy`.
- Impersonasi berdasarkan kemiripan merek dengan domain terverifikasi ialah sinyal, bukan putusan regulator. `unreported` bukan jaminan aman. Bukti regulator diutamakan dibanding feed global, dan path yang diblokir tidak memblokir seluruh domain.
- HaGeZi TIF Mini dibatasi 12.000 domain unik. GitHub Actions memeriksa seed dan melaporkan kegagalan feed; tidak perlu cron SELIDIKI di VPS.
- Verifier publik default mati. Perlu `ENABLE_NONCOMMERCIAL_URL_VERIFIERS=true`, monetisasi nonaktif, kunci provider, dan opt-in `live_url_verification: true`. Hanya origin yang dikirim; jangan aktifkan sebelum persetujuan privasi dan pengecekan syarat penggunaan. Tidak ada panggilan provider live saat tes.
- Impor: `node backend/scripts/importOjkSatgasPasti.js --dry-run --attachment-urls --file <layout.txt> --release <periode> --reference <URL-resmi>`; gunakan `--source bappebti_illegal` untuk Bappebti. PDF URL memerlukan `pdftotext`; lampiran nama harus dinormalisasi ke CSV/JSON untuk CLI. `--write-seed` memperbarui berkas saja; tanpa kedua flag tersebut perintah menulis ke SQLite yang dikonfigurasi. Periksa diff sebelum commit.

## Validasi dan gerbang produksi

- Lokal: Jest 28 suite / 325 tes, ESLint termasuk batas dependensi layanan baru, typecheck, `next build` dengan heap 1024 MB, dan scan browser (0 temuan; 124 aset). Dry-run impor Bappebti: 126 indikator. Tes API menggunakan SQLite terisolasi dan fixture feed, tanpa jaringan eksternal.
- Pada 8 Desember 2026, SSH read-only ke akun `deploy`: `127.0.0.1:3003` menolak koneksi (`curl` HTTP `000`). Baseline `200` dan restart count `tikum-app` belum terbukti. Tidak menjalankan build, sync, reload, atau perubahan layanan di VPS.
- Setelah operator menentukan owner/PM2 home yang benar dan membuktikan baseline empat layanan lain, rekam status/restart sebelum-tindakan, backup SQLite dan kode deploy, build dengan heap 1024 MB, satu sync produksi, lalu reload **hanya** `selidiki-app`. Pastikan tiga endpoint baru dan `/pinjol-legal` 200; uji kueri legal/impersonasi/ilegal; periksa DB/env `600`, DB <120 MB, RSS <300 MB, nol cron SELIDIKI, dan delta restart 0 pada empat layanan lain. Jangan menyatakan lulus sebelum semua hasil tersimpan.