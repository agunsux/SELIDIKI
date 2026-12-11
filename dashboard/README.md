# SELIDIKI Check

`dashboard` is the Next.js frontend workspace. The root Vercel configuration remains reserved for the legacy API project; select `dashboard` as the Root Directory for the new Vercel project and allow access to the root workspace lockfile. Use the Next.js preset and Node.js 22 or 24. Do not deploy the SQLite backend to this frontend project.

From the repository root:

```sh
npm ci
npm run build
npm run scan --workspace dashboard
npm run smoke --workspace dashboard
npm test --workspace backend -- --runInBand
node --test dashboard/scripts/pwa.test.mjs
```

The smoke test starts both local servers, exercises the built frontend and BFF against a temporary SQLite DB, and checks the default DB read-only. To also run the browser interactions, set `SELIDIKI_SMOKE_BROWSER` to an absolute path to a local Chrome or Chromium executable. For deployment, the backend image keeps its runtime data modules under `/app/data` and uses a separate persistent volume at `/var/lib/selidiki` for SQLite.

For frontend-only VPS reloads, `SKIP_STARTUP_DB_BOOTSTRAP=true` (or `1`) requires an existing WAL database with the current schema, and skips the directory seed and primary-admin reconciliation. Leave it unset or use `false` for installations or rollouts that need bootstrap. This flag governs startup only; normal application writes remain enabled.

The dashboard does not use `NEXT_PUBLIC_*` variables. CI rejects them in the
build environment, dashboard source, and env files. It builds with a synthetic
`SELIDIKI_INTERNAL_API_KEY` and checks browser assets and prerendered output for
that value without printing it.

The public landing page is `/`; the existing check desk is at `/check`. To
enable the demo and Android Beta forms, set `SELIDIKI_INTEREST_EMAIL` to a
monitored public inbox. The forms open email drafts; sending and list management
happen outside the web app. Set `SELIDIKI_SHOWCASE_SLUG` to an approved live
merchant slug to replace the fictional showcase. `/toko/contoh` is reserved
for the fictional demo.

## Environment

| Runtime | Variables |
| --- | --- |
| VPS / Railway backend | `NODE_ENV=production`, `PORT` (platform-provided on Railway), `SQLITE_DB_PATH` (absolute path on writable persistent volume), `ENTITY_HMAC_SECRET` (at least 32 characters), `JWT_SECRET`, `PILOT_API_KEYS` (include the BFF key), `CORS_ORIGIN` (frontend origin) |
| Optional backend settings | `SUPABASE_JWT_SECRET` if using Supabase JWTs; `BANK_VALIDATION_PROVIDER`, `BANK_VALIDATION_API_URL`, `BANK_VALIDATION_API_KEY`, `BANK_VALIDATION_TIMEOUT_MS` if enabling bank-name validation |
| Vercel frontend | `SELIDIKI_API_BASE_URL` (reachable HTTPS backend origin, no path), `SELIDIKI_INTERNAL_API_KEY` (matching backend pilot key), `SELIDIKI_INTEREST_EMAIL` (optional public inbox), `SELIDIKI_SHOWCASE_SLUG` (optional live merchant slug), `APP_BASE_URL` (optional; otherwise resolves from `VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_URL`) |

The frontend does not issue login credentials. The backend operator supplies short-lived user and moderator JWTs. The report form does not persist its JWT; the admin panel stores its bearer token in session storage until logout or tab close. Public check and chat endpoints remain callable through the BFF; the internal key authenticates the BFF to the backend, not individual visitors. Apply deployment-side abuse controls before enabling metered providers. Use free hosting only where the plan terms permit the intended use.