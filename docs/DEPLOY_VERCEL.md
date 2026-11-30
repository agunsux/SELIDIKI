# Deploy SELIDIKI Check to Vercel

This runbook covers the Next.js PWA only. Fly app `selidiki-api-id` owns the API, SQLite volume, and moderation data.

## Pre-deploy checklist

- [ ] Create or select the dedicated PWA project, not the legacy API project. In Vercel Project Settings choose **Next.js**, Root Directory **`dashboard`**, enable **Include source files outside of the Root Directory in the Build Step**, and select **Node.js 24.x**. The root npm workspace lockfile must be available. Keep the install/build commands from `dashboard/vercel.json`.
- [ ] Confirm plan eligibility and access controls. Use a separate staging backend and pilot key for previews; don't copy the production key into Preview or Development by default.
- [ ] In **Settings → Environment Variables**, set all three variables for **Production**:

  | Name | Production value | Exposure |
  | --- | --- | --- |
  | `SELIDIKI_API_BASE_URL` | `https://selidiki-api-id.fly.dev` — origin only, no `/api/v1` | Server-side proxy configuration |
  | `SELIDIKI_INTERNAL_API_KEY` | A dedicated pilot key whose exact value is in Fly's `PILOT_API_KEYS` | Server-side only; select the **Secret** variable type. |
  | `SELIDIKI_SITE_URL` | Exact canonical PWA HTTPS origin from Vercel's Domains setting, without a path | Public metadata, read during the build; leaving it unset falls back to localhost |

- [ ] Do not prefix any of these names with `NEXT_PUBLIC_` or expose them via Next.js `env` config. Do not add `JWT_SECRET`, `ENTITY_HMAC_SECRET`, `PILOT_API_KEYS`, `SQLITE_DB_PATH`, or `CORS_ORIGIN` to Vercel. Moderator JWTs are minted by the backend operator; the dashboard proxies them and never needs the signing secret. Set the PWA origin in Fly's `CORS_ORIGIN` for direct browser calls or origin checks. Normal dashboard requests are same-origin to the PWA; the proxy's hop to Fly does not depend on browser CORS.
- [ ] Verify Fly health and run the repository checks below. The local smoke uses a temporary database; it does not exercise the production pilot key or Vercel runtime.

```sh
curl --fail --silent --show-error --max-time 20 https://selidiki-api-id.fly.dev/health
npm ci
npm run build --workspace dashboard
npm run scan --workspace dashboard
npm run smoke --workspace dashboard
```

Expect Fly health HTTP `200`, `status: "ok"` and `db: "wal_ok"`, and zero secret matches in the scan. Set `SELIDIKI_SMOKE_BROWSER` to a local Chromium executable to run browser interactions. For a bundle leak test, use a disposable `SELIDIKI_INTERNAL_API_KEY` canary in the environment for **both** the local build and scan; do not use the production key.

## Candidate and production smoke

Use the HTTPS candidate deployment URL first, then repeat on the canonical production origin. Use staging fixtures for writes; never submit a real report or dispute, approve records, or upsert merchants as a production smoke test.

| Target | Expected |
| --- | --- |
| Fly `https://selidiki-api-id.fly.dev/health` | `200`, `db: "wal_ok"` |
| PWA `GET /`, `/lapor`, `/sanggah`, `/privasi`, `/admin` | `200`; pages render in Bahasa Indonesia. Open `/admin` without a token: it must not show queue data. |
| PWA `GET /manifest.json`, `/sw.js`, `/icon-192.png`, `/icon-512.png`, `/opengraph-image` | `200`; verify installability, service worker activation, and canonical HTTPS social metadata on `/`. |
| PWA `POST /api/selidiki/scam/analyze` with JSON `{"text":"Halo, rapat dimulai pukul 10.00.","source":"chat"}` | `200` JSON via the same-origin proxy. This can record analysis telemetry; use an approved fixture with no personal data. Browser Network must show no `X-API-Key` request header or secret in the response. |
| PWA `GET /api/selidiki/admin/reports?limit=1` and `/api/selidiki/admin/disputes?limit=1` | Anonymous: `401` JSON. With a short-lived moderator JWT entered in `/admin`: `200` JSON, `Cache-Control` contains `no-store`. Check logout; do not capture the JWT or queue contents in logs/screenshots. |
| PWA `GET /toko/<approved-live-slug>` and `/api/selidiki/merchants/<approved-live-slug>` | Page and JSON render the known merchant. A confirmed nonexistent slug returns `404`. Skip the positive check if there is no approved fixture. |

Make one request after normal Fly idle time, then repeat after it is warm; don't stop a production Machine to force this. The proxy allows up to 10 seconds for Fly, including reading the JSON response, inside a 15-second function budget. It returns no-store JSON: `503 LAYANAN_BELUM_SIAP` for missing/invalid configuration or upstream `503`, `504 LAYANAN_TIMEOUT` for a deadline/upstream `504`, and `502 LAYANAN_GAGAL` for other upstream failures or non-JSON/malformed-JSON success responses. The merchant HTML page shows a retry message rather than throwing on these statuses. The proxy does not automatically retry; after a write times out, check its result before resubmitting because Fly might have committed it.

## Rollback

1. Before promotion, record the previous known-good **production deployment ID**, domains, and its Fly/API-key compatibility. On a first launch there is no prior deployment to roll back to; smoke the candidate before assigning production traffic.
2. For a frontend regression, use Vercel **Project Overview → Production Deployment → Instant Rollback**. Select the known-good eligible deployment, review the domain list, and confirm. Repeat the production smoke checks and inspect Function logs and Fly health.
3. Rollback restores an existing build with its original environment configuration. If the failure is a mismatched or revoked pilot key, or a wrong origin, fix **Production** variables and make a new deployment. A Vercel rollback does not undo Fly releases, SQLite writes, or seed imports. If the API alone is unhealthy, triage Fly separately rather than changing or restoring its database as part of the PWA rollback.
4. After validating the fix, use **Undo Rollback** / promote the verified replacement to resume normal production assignment. Check the canonical domain in a fresh browser session; if only existing tabs are stale, verify the service worker update separately.

Vercel references: [monorepo settings](https://vercel.com/docs/monorepos/monorepo-faq), [environment variables](https://vercel.com/docs/environment-variables), [function duration](https://vercel.com/docs/functions/configuring-functions/duration), [Instant Rollback](https://vercel.com/docs/instant-rollback).