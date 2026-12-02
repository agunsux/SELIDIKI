# Panduan Kurasi & Validasi Data Cold-Start SELIDIKI

Panduan ini membantu tim pengelola menyiapkan 100–200 kasus terkurasi secara aman, patuh UU PDP, dan bebas tuduhan definitif sebelum diimpor ke antrean moderasi (`PENDING`).

## 1. Siapkan berkas lokal (gitignored)

Salin templat contoh ke berkas lokal yang diabaikan Git (`*.local.csv` atau `*.local.json`):

```sh
cp backend/seeds/curated_template.csv backend/seeds/curated.local.csv
```

> **Jangan pernah** meng-commit `curated.local.csv` atau `curated.local.json` ke Git. Berkas lokal hanya diproses di lingkungan tepercaya.

## 2. Format kolom yang wajib dipatuhi

| Kolom | Wajib | Aturan |
| --- | --- | --- |
| `id` | Ya | Unik per kasus, 1–64 karakter (`[a-zA-Z0-9_-]`), misal `case-2026-001`. |
| `phone` | Opsional* | Nomor HP/telepon Indonesia (`08...`, `628...`, `+628...`, atau `021...`). |
| `bankCode` | Opsional* | Kode bank/e-wallet Indonesia (misal `BCA`, `BRI`, `BNI`, `MANDIRI`, `BSI`, `CIMB`, `SEABANK`, `JAGO`, `DANA`, `OVO`, `GOPAY`, `SHOPEEPAY`, `LINKAJA`). |
| `account` | Opsional* | 6–20 digit nomor rekening/e-wallet sebagai teks agar angka `0` di depan tidak hilang. |
| `category` | Ya | Salah satu dari: `marketplace_scam`, `fake_investment`, `illegal_loan`, `phishing`, `fake_cs`, `apk_malware`, `romance_scam`, `social_engineering`, `dp_scam`, `cod_scam`, `other`. |
| `province` | Ya | Salah satu dari 38 provinsi resmi di Indonesia (misal `DKI Jakarta`, `Jawa Barat`). |
| `description` | Ya | Kronologi ringkas dan faktual (maks. 2.000 karakter). |

*\*Setiap baris wajib memiliki minimal `phone` ATAU pasangan `bankCode` + `account`.*

### Aturan Kepatuhan UU PDP & Bahasa Non-Definitif

- **Bebas data pribadi korban:** Jangan mencantumkan nama lengkap korban, NIK, alamat rumah, kode OTP, PIN, atau tangkapan layar sensitif di kolom `description`.
- **Bahasa indikatif & faktual:** Jelaskan pola peristiwa secara objektif (contoh: *"Pesan meminta pemasangan file .apk dan transfer DP di luar marketplace"*). Jangan memakai label tuduhan kriminal definitif.

## 3. Validasi dry-run (tanpa menulis ke database)

Dari direktori `backend/`, jalankan validator terlebih dahulu:

```sh
npm run seed:validate -- --file seeds/curated.local.csv
```

Pastikan `errorRows: 0` dan kode keluar `0` sebelum melanjutkan impor. Validator memeriksa:
- Normalisasi nomor HP dan rekening (`EntityNormalizer`)
- Kode bank/e-wallet dan 38 provinsi Indonesia
- Duplikasi `id` / kunci seed deterministik
- Kepatuhan bahasa non-definitif (menolak istilah tuduhan definitif beserta nomor baris)

## 4. Impor aman ke antrean moderasi (`PENDING`)

1. Ganti semua contoh sintetis sebelum mengimpor data nyata. Atur `SQLITE_DB_PATH` ke jalur absolut berkas SQLite target dan cadangkan berkas tersebut. Jangan gunakan `backend/data/db.sqlite` untuk uji coba.
2. Jalankan impor dari direktori `backend/`:

```sh
npm run seed:import -- --local curated.local.csv
```

3. Seluruh data masuk dengan status `PENDING` dan skor risiko awal `0` (tidak langsung menaikkan skor publik). Tinjau dan setujui setiap kasus melalui `/admin` agar tercatat di `risk_score_history` dan `moderation_audit_logs`.
