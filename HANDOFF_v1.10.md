# SELIDIKI v1.10 — Handoff lokal (11 Desember 2026)

**Gerbang lokal Stage 5 lulus.** Perubahan v1.10 dibangun di atas `0d48e8e`. Status produksi harus dikonfirmasi terpisah dengan smoke live Stage 6.

- Web/API/WA: tip HTTPS opsional dan kontekstual; pengajuan `/verify`, moderasi `/admin`, profil `/toko/[slug]`, dan redirect kanonis `/v/[slug]`. Profil dan lookup memakai status efektif yang sama. Laporan `APPROVED` atau `PENDING` berbukti pada salah satu kanal menahan lencana. Status administratif dan status publik dipisahkan. Kolom `official_*` yang sudah ada digunakan kembali untuk HMAC dan data tersamar; migrasi menambah kolom metadata dan indeks tanpa menghapus data lama.
- Reverse Penny-Drop manual: operator harus memeriksa identitas usaha, kendali WhatsApp, dan bukti rekening sebelum menyetujui. Jangan menampilkan rekening tujuan yang belum dikonfirmasi. `SELIDIKI_VERIFY_ADMIN_WA` opsional (nomor internasional `628…`, tanpa `+`) untuk CTA konfirmasi. Pilot enam bulan, tanpa transfer.
- Android `1.9.2+3`: kartu opsional dan satu CTA ke profil HTTPS kanonis pada host SELIDIKI. Tidak ada CTA pembayaran eksternal.

## Pemeriksaan lokal

| Gerbang | Hasil |
|---|---|
| Jest `--runInBand --detectOpenHandles` | 336/336, 30 suite, termasuk DI |
| ESLint, `tsc --noEmit`, Next build | Lulus |
| Scan dashboard | 0 temuan, 137 aset browser |
| Flutter `analyze` dan `test` | 0 temuan, 24/24 tes |
| Android release | AAB 52.237.705 byte, APK 52.542.758 byte; keduanya bertanda tangan produksi |
| Izin dan alignment | Tepat `INTERNET`, `ACCESS_NETWORK_STATE`, `RECORD_AUDIO`; `zipalign -P 16` APK; 12 ELF per artefak lulus pemeriksaan `PT_LOAD`; AAB `PAGE_ALIGNMENT_16K` |
| Smoke dashboard | **Lulus (exit 0)**, termasuk Chromium 375 px dan 1280 px. Beranda tetap memakai judul baseline; `/pricing`, `/verify`, `/toko/contoh` 200; `/v/contoh` 308; pengajuan tidak valid 400 tanpa insert; alur `PENDING → VERIFIED → UNDER_REVIEW → REVOKED` dan penghilangan lencana saat auto-suspend lolos. SHA-256 SQLite default tidak berubah. |

Sertifikat: `CN=SELIDIKI, OU=Engineering, O=Shinerva, L=Bandung, ST=Jawa Barat, C=ID`. Artefak di `mobile/build/app/outputs/`, diabaikan Git dan tidak dibangun ulang saat pengujian smoke.

Sebelum deploy Stage 6, rekam baseline empat proses PM2 sesuai cakupan rilis: `selidiki-app`, `shinerva`, `shinerva-com`, dan `salmo-web`. Reload hanya `selidiki-app` dan bandingkan PID serta restart count ketiga layanan saudara setelah smoke live.

Aktivasi oleh pemilik setelah deploy: isi `SELIDIKI_SUPPORT_URL=https://…` di `/var/www/selidiki/.env.production`, lalu jalankan `pm2 reload selidiki-app --update-env`.