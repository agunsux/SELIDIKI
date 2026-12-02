# SELIDIKI v1.2 — Telegram & WhatsApp Cloud API Bot ("2 Pintu, 1 Otak") Handoff Report

## Verdict: `PASS`

All phases of the **SELIDIKI v1.2** directive are implemented and verified locally on isolated branch `feat/v1.2-chat-bots`. No commits were made to `main`, no tags were altered, and nothing was pushed or deployed.

> **Branch Note:** At start of run, `main` (`fe96707`) had a stale, uncommitted merge from `feat/v1.1-commercial-ops` (`7a85bc9`, `.git/MERGE_HEAD` with 0 conflicts). Per Guardrail #1 (*do not commit on `main`*), that unfinished merge was aborted cleanly without modifying `main`, and `feat/v1.2-chat-bots` was branched directly from `feat/v1.1-commercial-ops` (`7a85bc9`, a strict descendant of `main`). Merging `feat/v1.2-chat-bots` into `main` includes both v1.1 and v1.2 cleanly.

---

## 1. Git Log on `feat/v1.2-chat-bots`

- `51fc40c` — `feat(backend): add Telegram and WhatsApp Cloud API webhooks with quota and UU PDP hashing`
- `0694706` — `feat(dashboard,docs): surface bot metrics in /admin, optional bot links, and setup runbook`
- *(plus this handoff commit on `feat/v1.2-chat-bots`)*

Base commit: `7a85bc9` (`feat/v1.1-commercial-ops`). Branch `main` remains untouched at `fe96707`.

---

## 2. Raw Verification Results

| Check | Command / Scope | Raw Result |
|---|---|---|
| **DI Boundary Scan** | `backend/services/` (`22` JS files) & `backend/routes/` (`8` JS files) | `DI_SERVICES_VIOLATIONS=0`, `DI_ROUTES_VIOLATIONS=0` |
| **Non-Definitive Label Scan** | `backend/` (excl. `test/`), `dashboard/`, `docs/` (`447` files) | `LABEL_VIOLATIONS=0` |
| **Backend Test Suite** | `cd backend && npm test -- --runInBand --detectOpenHandles` | `Test Suites: 20 passed, 20 total` · `Tests: 286 passed, 286 total` · `0` open handles (`11.396 s`) |
| **Frontend Production Build** | `npm run build --workspace dashboard` | `0` errors (`Next.js 16.4.6 Turbopack`, `13/13` static/dynamic routes compiled cleanly) |
| **Frontend Secret & Env Scan** | `npm run scan --workspace dashboard` | `Frontend label matches: 0` · `Private key references outside proxy: 0` · `NEXT_PUBLIC_* violations: 0 env, 0 files` · `Browser asset leaks: 0 (73 checked)` |
| **E2E + Chromium Smoke (Default)** | `SELIDIKI_SMOKE_BROWSER=chrome.exe npm run smoke --workspace dashboard` | PASS · `375px` & `1280px`: `overflow=0px`, `console/page errors=0` across `/`, `/check`, `/modus`, `/developers`, `/admin` (all 5 tabs incl. `Cek via Bot Bulan Ini`) |
| **E2E + Chromium Smoke (BotStrip ON)** | Same with `SELIDIKI_TELEGRAM_BOT_URL` & `SELIDIKI_WHATSAPP_BOT_URL` set | PASS · `375px` & `1280px`: `overflow=0px`, `console/page errors=0` |
| **Default SQLite Hygiene** | `backend/data/db.sqlite` (read-only) | `0` rows across all tables · SHA256 unchanged: `aa868e88f62692aa2414053d9fcf482fec602e3ebfa1f24d7dabd3dfd668c728` |

---

## 3. Summary of Delivered Components

### Backend (`backend/`)
- **Additive Schema & PG Parity:** `bot_processed_events` (idempotency) & `bot_usage_logs` (UU PDP `sender_hash` only) in `backend/db/sqliteMigrations.js` and `backend/db/migrations/007_chat_bot_channels.sql`.
- **Repository:** `backend/repositories/BotRepository.js` (exported as `botRepo` in `backend/repositories/index.js`).
- **Core Orchestrator ("1 Otak"):** `backend/services/botAssistantService.js` + `backend/utils/botReplyFormatter.js` reusing `EntityCheckService` and `ScamAnalyzerService` directly in-process (smart auto-routing: help -> direct bank/e-wallet -> direct phone -> forwarded/free-form chat + up to 2 embedded entity checks into 1 compact plain-text reply `<= 1,200` chars).
- **Webhook Transport & Routes (Fly.io Auto-Suspend Safe):** `backend/services/botTransportService.js` (native `fetch`, 8s timeout, injectable for tests) and `backend/routes/webhooks.js` (`POST /api/v1/webhooks/telegram`, `GET/POST /api/v1/webhooks/whatsapp`) with `req.rawBody` HMAC-SHA256 verification in `backend/server.js`.
- **Health, Metrics, Prod Guard & Setup CLI:** `telegramBotEnabled` / `whatsappBotEnabled` in `GET /health`, `botStats` in `GET /api/v1/admin/metrics`, synced `docs/openapi.v1.yaml` + `backend/docs/openapi.v1.json`, optional/fail-fast partial checks in `backend/scripts/verifyProdEnv.js`, `backend/.env.example`, and `backend/scripts/setupTelegramWebhook.js`.
- **Tests:** `backend/test/chat_bots_webhook.test.js` (zero live HTTP calls; full coverage of auth/HMAC, deduplication, quota enforcement, UU PDP hash-only proof, non-definitive wording, `/health`, `/admin/metrics`, `verifyProdEnv`, and Telegram webhook helper).

### Dashboard & Docs (`dashboard/`, `docs/`)
- **`/admin` Tab 4 (`Metrik & Audit 90 Hari`):** Added KPI card **Cek via Bot Bulan Ini** (`totalThisMonth`, `telegramThisMonth`, `whatsappThisMonth`, `quotaBlockedThisMonth`) in `dashboard/components/moderation.tsx`.
- **Optional Server-Only Bot Strip:** `dashboard/lib/bot-links.ts` (`import 'server-only'`) + `dashboard/components/bot-strip.tsx` wired into `/` and `/check` (renders nothing when unset; zero `NEXT_PUBLIC_*` variables), documented in `dashboard/.env.example`.
- **Founder Setup Runbook:** `docs/BOT_SETUP_RUNBOOK.md` (concise Bahasa Indonesia 5-minute activation guide).

---

## 4. Local Merge Command (After Founder Review)

```bash
git checkout main && git merge --no-ff feat/v1.2-chat-bots
```

---

## 5. Fly.io Secrets Template (Telegram & WhatsApp Cloud API)

Set only the channel(s) you want enabled (unset channels stay disabled gracefully):

```bash
# 1. Telegram Bot (Rp0)
fly secrets set -a selidiki-api-id \
  PUBLIC_SITE_URL="https://selidiki-check.vercel.app" \
  TELEGRAM_BOT_TOKEN="<TOKEN_DARI_BOTFATHER>" \
  TELEGRAM_WEBHOOK_SECRET="<SECRET_ACAK_MIN_16_CHAR>" \
  TELEGRAM_MONTHLY_LIMIT="100"

# 2. Register Telegram webhook (run once after fly deploy)
TELEGRAM_BOT_TOKEN="<TOKEN_DARI_BOTFATHER>" \
TELEGRAM_WEBHOOK_SECRET="<SECRET_ACAK_MIN_16_CHAR>" \
API_PUBLIC_URL="https://selidiki-api-id.fly.dev" \
node backend/scripts/setupTelegramWebhook.js

# 3. WhatsApp Cloud API (Meta Developers — all 4 secrets required together)
fly secrets set -a selidiki-api-id \
  PUBLIC_SITE_URL="https://selidiki-check.vercel.app" \
  WHATSAPP_ACCESS_TOKEN="<META_PERMANENT_ACCESS_TOKEN>" \
  WHATSAPP_PHONE_NUMBER_ID="<PHONE_NUMBER_ID>" \
  WHATSAPP_VERIFY_TOKEN="<VERIFY_TOKEN_ACAK>" \
  WHATSAPP_APP_SECRET="<META_APP_SECRET>" \
  WHATSAPP_FREE_MONTHLY_LIMIT="5"
```

Optional Vercel server-only env vars for `dashboard/` (no `NEXT_PUBLIC_*`):
- `SELIDIKI_TELEGRAM_BOT_URL=https://t.me/<your_bot_username>`
- `SELIDIKI_WHATSAPP_BOT_URL=https://wa.me/<62xxxxxxxxxx>`
