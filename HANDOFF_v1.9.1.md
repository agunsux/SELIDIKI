# SELIDIKI v1.9.1 release handoff

- Android: default `id.selidiki.app`, version `1.9.1` (code `2`), target SDK 36. Legacy Play listing override: `ORG_GRADLE_PROJECT_selidikiLegacyPackage=true`.
- Account deletion: `https://selidiki.id/hapus-akun` or Android **Pusat Privasi → Hapus Akun Permanen**. Requires the current password; self-service cannot delete administrators. The server deletes the account and its sessions, and unlinks retained reports. Android also clears history on the device used for deletion; web deletion does not remotely erase local history on other devices.
- Reporting accepts email Bearer and cookie sessions as well as legacy JWTs. New reports start pending; they do not immediately change risk scores.
- All 104 snapshot BI-FAST entries support SELIDIKI community lookup. BIC fallback is not a transfer code or bank-side account validation.

## QA evidence

- Backend: 29 Jest suites / 328 tests, including layered dependency checks; ESLint passed. Release tests cover admin 403, wrong password, origin rejection, email-session reporting, report unlinking, and all 104 bank identifiers.
- Dashboard: TypeScript, production build and client secret scan passed.
- Flutter: 21 tests and analysis passed. The report-client fixture verifies the Bearer header and the pending receipt.
- APK `C:/Users/RYZEN/.antigravity-ide/SELIDIKI/mobile/build/app/outputs/flutter-apk/app-release.apk`: 52,542,766 bytes. SHA-256 `eb7f6b917d3ff39239b94fbf075bd5bf2698da9fbf0f134a1076f8a19b7fc800`.
- AAB `C:/Users/RYZEN/.antigravity-ide/SELIDIKI/mobile/build/app/outputs/bundle/release/app-release.aab`: 52,224,501 bytes. SHA-256 `3a9296abe46c848db4ca45b9ec9162ba69e4e48be694b5f8fe742127cdd51288`.
- APK passed `zipalign -c -P 16 4`; AAB declares `PAGE_ALIGNMENT_16K`. All eight 64-bit native libraries in each archive passed the ELF load-segment alignment check. Both manifests list exactly `INTERNET`, `ACCESS_NETWORK_STATE`, and `RECORD_AUDIO`; the archive scan found no matching keystore, private key, or API-key markers.

## Play upload gate

Both artifacts use Android Debug certificates and are **QA only**. The owner must check the private Play Console for an existing `id.selidiki.selidiki` draft, confirm the version code and registered upload certificate, and rebuild locally with the correct package and upload keystore. See `C:/Users/RYZEN/.antigravity-ide/SELIDIKI/mobile/PLAY_STORE_CLOSED_TESTING.md` for signing instructions. Recheck the rebuilt AAB and test it on-device before upload. Do not share passwords or commit keystore files.

## Deployment

The script checks the expected commit, uses a 1024 MB dashboard build heap cap, reloads only `selidiki-app`, compares PID and restart counts for other PM2 services, verifies cron and permissions, and smoke-tests temporary account deletion without submitting production reports. To run it from PowerShell after the tested commit is on `origin/main`:

```powershell
Set-Location 'C:\Users\RYZEN\.antigravity-ide\SELIDIKI'
$sha = (git rev-parse HEAD).Trim()
ssh -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=yes -i "$HOME\.ssh\shinerva-key.pem" agunsux@139.190.110.49 "cd /var/www/selidiki && git fetch origin main && git show ${sha}:scripts/deploy-v191.sh | bash -s -- $sha"
```