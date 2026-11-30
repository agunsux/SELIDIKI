# Deploy SELIDIKI Check (Fly.io + Temporary `*.vercel.app`)

This runbook covers the initial live launch using a temporary `https://<your-app>.vercel.app` domain for the Next.js PWA (`dashboard/`) and `https://selidiki-api-id.fly.dev` for the Fly.io SQLite API (`backend/`), before `selidiki.id` is purchased.

## Vercel project settings

Create or select the dedicated PWA project (not the legacy root API project):

- **Framework Preset:** Next.js
- **Root Directory:** `dashboard`
- **Build & Development Settings:** Keep the install and build commands from `dashboard/vercel.json` (`cd .. && npm ci --workspace dashboard --include-workspace-root=false` and `npm run build`), enable **Include source files outside of the Root Directory in the Build Step**, and select **Node.js 24.x**.
- **Preview vs Production:** Use a separate staging backend and pilot key for previews; do not copy the production pilot key into Preview or Development.

### Vercel Production Environment Variables

| Name | Production value | Notes |
| --- | --- | --- |
| `SELIDIKI_API_BASE_URL` | `https://selidiki-api-id.fly.dev` | Origin only, no `/api/v1` path |
| `SELIDIKI_INTERNAL_API_KEY` | Dedicated key present in Fly's `PILOT_API_KEYS` | Mark as **Secret**; server-side BFF proxy only |
| `SELIDIKI_INTEREST_EMAIL` | Monitored public inbox (e.g. `team@gmail.com`) | Enables the demo and Android Beta `mailto:` draft forms; leave unset/blank to keep them closed |
| `SELIDIKI_SHOWCASE_SLUG` | *(Optional)* Approved live merchant slug | Blank uses the fictional `/toko/contoh` showcase |
| `APP_BASE_URL` | *(Optional)* `https://<your-app>.vercel.app` | Overrides `VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_URL` for `metadataBase`, `robots.txt`, and `sitemap.xml` |

> **Security rule:** Do **not** prefix any variable with `NEXT_PUBLIC_` or expose it in `next.config.ts`. Do **not** put `JWT_SECRET`, `ENTITY_HMAC_SECRET`, `PILOT_API_KEYS`, `SQLITE_DB_PATH`, or `CORS_ORIGIN` on Vercel. Normal PWA traffic uses the same-origin `/api/selidiki/*` BFF proxy; Fly's `CORS_ORIGIN` controls direct browser/admin origin checks.

---

## Live launch sequence

### 1. Pre-flight checks (local)

```sh
npm ci
npm test --workspace backend -- --runInBand
npm run build --workspace dashboard
npm run scan --workspace dashboard
npm run smoke --workspace dashboard
```

Expect all Jest suites to pass, `npm run scan --workspace dashboard` to report zero `NEXT_PUBLIC_*` or secret leaks, and `npm run smoke` to pass against a temporary SQLite database. For browser checks in `smoke`, set `SELIDIKI_SMOKE_BROWSER` to a Chromium executable path.

### 2. Deploy the Fly.io backend (`selidiki-api-id`)

1. Create the single persistent SQLite volume in Singapore (`sin`) before first deploy (only run one Machine per SQLite volume):

   ```sh
   fly volumes create selidiki_data --app selidiki-api-id --region sin --size 1
   ```

2. Set Fly secrets (generate random 32+ byte hex values for `ENTITY_HMAC_SECRET`, `JWT_SECRET`, and `PILOT_API_KEYS`; set `CORS_ORIGIN` to your exact `*.vercel.app` origin—no wildcards):

   ```sh
   fly secrets set --app selidiki-api-id \
     ENTITY_HMAC_SECRET="<64-hex>" \
     JWT_SECRET="<64-hex>" \
     PILOT_API_KEYS="<pilot-key>" \
     CORS_ORIGIN="https://<your-app>.vercel.app"
   ```

3. Deploy from the repository root (`--ha=false` ensures Fly provisions a single Machine attached to `selidiki_data`):

   ```sh
   fly deploy --remote-only --depot=false --ha=false
   ```

4. Verify `/var/lib/selidiki` permissions (`node` = `1000:1000`) and health endpoint:

   ```sh
   fly logs -a selidiki-api-id
   curl --fail --silent --show-error --max-time 20 https://selidiki-api-id.fly.dev/health
   ```

   Expect HTTP `200`, `"status": "ok"`, and `"db": "wal_ok"`. If a pre-existing volume was ever created with root ownership, run `fly ssh console -a selidiki-api-id -C "chown -R 1000:1000 /var/lib/selidiki"` and restart the Machine.

### 3. Stage B seed & moderator token

`backend/scripts/seedInitialData.js` intentionally disables synthetic `demo_cases.json` seeding when `NODE_ENV=production`. To import curated Stage B records on Fly without creating root-owned SQLite WAL files, upload your gitignored `*.local.json` file to `/app/seeds/` (via `fly ssh sftp`) and run as user `node`:

```sh
fly ssh console -a selidiki-api-id -C "su -s /bin/sh node -c 'cd /app && node scripts/seedInitialData.js --local curated.local.json'"
```

*(For local/staging non-production seeding only, run `node backend/scripts/seedInitialData.js` from the repo root.)*

To mint a short-lived moderator JWT for `/admin` (never commit or log the token):

```sh
fly ssh console -a selidiki-api-id -C "su -s /bin/sh node -c 'cd /app && node scripts/mintAdminToken.js --sub admin-founder --expires 12h'"
```

### 4. Deploy the Vercel PWA

1. Confirm Vercel Project Settings (`Root Directory = dashboard`, **Include source files outside of the Root Directory in the Build Step** enabled, **Node.js 24.x**) and the Production Environment Variables table above.
2. Deploy to Production and note the assigned `https://<your-app>.vercel.app` URL.
3. If Vercel assigned a different `*.vercel.app` subdomain than what you set in Step 2, update Fly's `CORS_ORIGIN` immediately:

   ```sh
   fly secrets set --app selidiki-api-id CORS_ORIGIN="https://<your-actual-app>.vercel.app"
   ```

   If `APP_BASE_URL` was left unset on Vercel, `VERCEL_PROJECT_PRODUCTION_URL` resolves automatically to your assigned `*.vercel.app` domain.

### 5. Post-deploy smoke test

1. Run the live backend & CORS check from a trusted shell where `JWT_SECRET` matches Fly:

   ```sh
   BASE_URL=https://selidiki-api-id.fly.dev PWA_ORIGIN=https://<your-app>.vercel.app node scripts/verify-live.mjs
   ```

2. Verify every live PWA route and proxy behavior (never submit fake live reports, disputes, or merchants against production):

| Target | Expected |
| --- | --- |
| Fly `GET https://selidiki-api-id.fly.dev/health` | `200`, `status: "ok"`, `db: "wal_ok"` |
| PWA `GET /`, `/check`, `/lapor`, `/sanggah`, `/privasi`, `/syarat`, `/admin` | `200`; Bahasa Indonesia UI; `/admin` without a token shows no queue data |
| PWA `GET /manifest.json`, `/sw.js`, `/robots.txt`, `/sitemap.xml`, `/opengraph-image` | `200`; `robots.txt` and `sitemap.xml` reference `https://<your-app>.vercel.app` |
| PWA `POST /api/selidiki/scam/analyze` with `{"text":"Halo, rapat dimulai pukul 10.00.","source":"chat"}` | `200` JSON via BFF; browser Network tab shows no `X-API-Key` header or secret |
| PWA `GET /api/selidiki/admin/reports?limit=1` & `/disputes?limit=1` | Anonymous `401`; with moderator JWT in `/admin`: `200` JSON with `Cache-Control: no-store` |
| PWA `GET /toko/contoh` and `/toko/toko-tidak-ada` | `/toko/contoh` returns `200`; nonexistent slug returns `404` |

The BFF proxy enforces a 10s Fly timeout inside a 15s function budget and returns `no-store` JSON (`503 LAYANAN_BELUM_SIAP`, `504 LAYANAN_TIMEOUT`, `502 LAYANAN_GAGAL`) without retrying writes automatically.

---

## Later: Migrating to `selidiki.id`

Once `selidiki.id` is purchased, only 2–3 settings need updating:

1. **Vercel Domains (`dashboard` project):** Add `selidiki.id` (and redirect `www.selidiki.id`) under **Settings → Domains**. If you explicitly set `APP_BASE_URL` on Vercel, update it to `https://selidiki.id` and redeploy (if omitted, `VERCEL_PROJECT_PRODUCTION_URL` updates automatically on the next deployment).
2. **Fly.io `CORS_ORIGIN` secret:** Update `CORS_ORIGIN` on `selidiki-api-id` (keep both origins comma-separated briefly during cutover if needed; this also updates `actions.disputeUrl` unless `SELIDIKI_DISPUTE_URL` is overridden):

   ```sh
   fly secrets set --app selidiki-api-id CORS_ORIGIN="https://selidiki.id"
   ```

3. *(Optional)* **Custom API domain (`api.selidiki.id`):** Only if you attach a Fly TLS certificate (`fly certs add api.selidiki.id -a selidiki-api-id`), update Vercel's `SELIDIKI_API_BASE_URL` to `https://api.selidiki.id` and redeploy.

---

## Rollback

- **Frontend regression:** Use Vercel **Project Overview → Production Deployment → Instant Rollback** to restore a prior production build, then re-run the smoke checks. Note that rollback restores the old deployment's env vars as well; if the issue is a mismatched pilot key or origin, fix Production env vars and trigger a fresh deployment.
- **Backend issue:** Triage Fly (`fly logs -a selidiki-api-id`, `fly releases -a selidiki-api-id`) independently; never overwrite `/var/lib/selidiki` during a frontend rollback.
