# SELIDIKI Android

Aplikasi Flutter untuk cek risiko, direktori regulator, Radar dan privasi. Cek tamu menggunakan proxy resmi di domain SELIDIKI. Akun email opsional dan tidak memerlukan konfigurasi Firebase.

Dari `mobile/`, dengan Flutter 3.50.1, JDK 21 dan SDK Android 36:

```powershell
flutter pub get
flutter analyze
flutter test
flutter build apk --release --dart-define=API_BASE_URL=https://selidiki.id
flutter build appbundle --release --dart-define=API_BASE_URL=https://selidiki.id
```

Lihat `PLAY_STORE_CLOSED_TESTING.md` untuk signing, Data Safety, dan gerbang kebijakan. Jangan unggah AAB yang ditandatangani dengan debug key.