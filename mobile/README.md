# SELIDIKI Check — Flutter MVP

The default entry point is `lib/main.dart`. It opens the three Material 3 screens
without Firebase initialization. The typed Dio client speaks directly to the
hardened routes documented in the repository's `docs/openapi-v1.yaml`. The old
prototype feature files are not part of this navigation or API flow.

```sh
flutter pub get
flutter test
flutter run --dart-define=API_BASE_URL=https://selidiki-api-id.fly.dev
```

Pass an **origin only**, without `/api/v1`. The default is
`http://10.0.2.2:3000` for an Android emulator and a local backend. Local cleartext
may require a debug-only network policy. Use HTTPS on a device. The repository
currently contains only a partial Android host; generate the desired Flutter
platform host (`flutter create --platforms=android .` from `mobile/`, or generate
in a separate folder and merge) before device builds. Review the generated files
and ensure the Android manifest retains the `INTERNET` permission.

Use **Akses API** (lock icon) to enter a short-lived user JWT issued by the
operator. It is kept only in Riverpod memory and cleared on demand or when the
process exits. The app does not issue credentials or embed pilot keys. All three
POST routes need credentials in normal use; `/health` does not. A report sends a
real write; use a local or staging backend for report smoke tests.

The optional sender number in Pindai is appended to `text`; the API does not
define a separate sender field. The report screen displays a pending receipt,
not an estimated risk score. Requests are not automatically retried.

## Model fixtures

From the repository root, with the Node workspaces installed:

```sh
node mobile/test/capture_v1_fixtures.cjs
```

The generator replays the exact Postman requests through the local Express app,
using a temporary SQLite WAL database and ephemeral synthetic credentials. The
Postman collection contains requests, not saved responses. `flutter test` checks
request parity with that collection and parses the captured JSON responses.