# Stage B runtime and seeding

Build the image from the **repository root** (`docker build -f backend/Dockerfile .`)
so the npm workspace lockfile is available. The image starts as the `node`
user, checks the production environment, initializes SQLite additively, and
starts the HTTP server. It does not seed data on startup.

- **VPS:** Before starting Compose, create `backend/sqlite-data` and make it writable
  by container UID/GID `1000:1000`. Populate `backend/.env` using the example;
  use generated secrets and replace the example pilot keys. The Compose file is
  `backend/docker-compose.prod.yml`. Run only one replica per database volume.
- **Railway:** Use the repository root as the build context, the Dockerfile at
  `backend/Dockerfile`, and `/health` as the health check. For existing services
  using Railway's legacy Config as Code, select `/backend/railway.json`; configure
  those same settings directly for new services. Attach a writable volume at
  `/var/lib/selidiki` and use a single replica. The Dockerfile defaults to
  `SQLITE_DB_PATH=/var/lib/selidiki/db.sqlite`; do not mount over `/app/data`,
  which contains application code.
- **Cloud Run:** The image listens on the injected `PORT`. Use the SQLite image
  only for disposable workloads on Cloud Run; the instance filesystem is
  ephemeral and SQLite WAL is not suitable for network filesystems. Use a VPS
  or Railway volume for durable moderation data with this backend.

`GET /health` checks the local SQLite journal mode and does not call external
providers. An unset `BANK_VALIDATION_API_KEY` does not block startup. When it is
blank, or when `NODE_ENV=test`, bundled paid lookup integrations are disabled.

## Founder admin access

From `backend/`, in a trusted shell with the backend's `JWT_SECRET` already
exported, run `node scripts/mintAdminToken.js --sub admin-founder --expires 12h`.
Paste the resulting bearer token into `/admin`. Prefer a shorter lifetime for
routine use. Treat the token like a password; do not put it in Git, CI logs,
or browser URLs. This helper does not expose an HTTP token-minting endpoint.

## Seed data (explicit opt-in)

In a non-production environment, run `node backend/scripts/seedInitialData.js`
from the repository root. The 25 synthetic cases create 50 pending reports (one
phone and one bank account or wallet per case). No report is auto-approved and
no risk score is assigned. A second run skips the existing seed identities,
including any records that have already been moderated.

For curated cases, put a JSON array in a gitignored file such as
`backend/seeds/curated.local.json`, then run
`node backend/scripts/seedInitialData.js --local curated.local.json`. Supply a
stable unique `id`, `category`, `province`, and `description`, and at least one
of `phone` or the pair `bankCode` and `account`. Use strings for identifiers so
leading zeroes survive. Keep personal data out of free-text descriptions. CSV
sources may be stored locally but must be converted to this JSON format before
import. Local seed files are excluded from the image; use a controlled manual
import with access to the target SQLite volume and the server's HMAC secret.

The import is transactional. Changing the content for an existing seed ID does
not replace the original report. Back up the database before a curated import.