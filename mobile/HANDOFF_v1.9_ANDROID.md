# SELIDIKI v1.9 — handoff Android

Baseline server `43eb1f6`; source changes confined to `mobile/`. No deployment, service reload, or backend change.

## Android outputs (local QA, not Play uploads)

| Path under `C:\Users\RYZEN\.antigravity-ide\SELIDIKI\mobile` | Bytes |
| --- | ---: |
| `build/app/outputs/flutter-apk/app-release.apk` | 52,510,006 |
| `build/app/outputs/bundle/release/app-release.aab` | 52,161,387 |

`id.selidiki.selidiki`, versionName `1.9.0`, versionCode `1`, minSdk `24`, target/compile SDK `36`. Both release-mode outputs used the debug certificate because no owner upload key was configured. APK ZIP alignment checked with `zipalign -c -P 16 4`; this is not a runtime 16 KB smoke test.

## Scope and verification

- Flutter 3.50.1, Temurin JDK 21.0.13.1, Android SDK/build tools 36. `flutter pub get`, `flutter analyze` (no issues), and `flutter test` (19 passed). No physical Android device or Android emulator connected for runtime testing.
- Main manifest: `INTERNET`, `ACCESS_NETWORK_STATE`, `RECORD_AUDIO` (requested only for on-device `id-ID` dictation; Android 12+ and a compatible local model). Merged manifest additionally has AndroidX's app-private `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`; cleartext and backups disabled. Secret-pattern and bundled-secret-file scan returned zero findings in both packaged archives and source inspection.
- Screens: Cek universal/rekening, Direktori, Radar, Lapor, Privasi/riwayat, and optional email account. Android Share Sheet handles cold and warm `ACTION_SEND text/plain`; it starts a search. Warning card shares a summary without the original input.
- Production guest path `/api/selidiki/search/universal` returned `verified_legal` for AdaKami, `high_risk` plus impersonation for a synthetic `.example` domain, `confirmed_illegal` for Dana Siap, and `unreported` for a neutral `.example` domain. Direct `/api/v1/search/universal` is not a guest endpoint. Account lookup uses the existing proxy and bank abbreviations; live BCA smoke returned HTTP 200. All 104 banks are listed, but the snapshot supplies the fields needed for lookup on only 10.
- Live snapshot: 94 Pindar, 28 crypto traders, 104 BI-FAST banks, separately 109 Satgas PASTI names. Full lists cached after a successful sync; refreshed after 18 hours while active/resumed. Offline access requires a previous successful sync. Device latency not benchmarked.
- Login/signup consume `Set-Cookie` on the official origin and keep the opaque session in `flutter_secure_storage`; `/auth/me` and `/auth/logout` accept Bearer sessions. Authentication flow covered by mocked responses; no production account was created. `/api/v1/reports` does not accept this session type in the deployed backend; the form does not claim a successful report on 401.
- **Play blockers:** owner upload key, functional account/data deletion path, confirmed Data Safety disclosures, and device smoke testing. See `PLAY_STORE_CLOSED_TESTING.md`.