'use strict';

/**
 * SELIDIKI v1.3 Beta Rp 0 — Unified Single-Process Server (Express API + Next.js PWA)
 *
 * Runs inside a single lightweight PM2 process (`selidiki-app`) bound to 127.0.0.1:3004:
 *  - Express API & probes: /health, /ready, /live, /metrics, /api/v1/*, /api/v2/*, /api/public/*, /api/dashboard/*, /api/audit*, /enterprise/*
 *  - Next.js PWA & BFF:    /, /check, /radar, /pricing, /privacy, /privasi, /modus, /lapor, /sanggah, /toko/*, /developers, /admin, /api/selidiki/*, /_next/*
 *
 * Zero in-process cron jobs (ENABLE_CRON=false). Data sync runs externally via GitHub Actions -> POST /api/v1/internal/seed-sync.
 */

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const dotenvPath = require.resolve('dotenv', {
  paths: [__dirname, path.join(__dirname, 'backend')],
});
const dotenv = require(dotenvPath);

function loadEnvFile() {
  const candidates = [];
  if (process.env.ENV_FILE) {
    candidates.push(path.resolve(process.env.ENV_FILE));
  }
  if (process.env.NODE_ENV === 'production') {
    candidates.push(path.join(__dirname, '.env.production'));
  }
  candidates.push(path.join(__dirname, '.env'));

  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      dotenv.config({ path: filePath, override: false });
      return filePath;
    }
  }
  return null;
}

loadEnvFile();

// Default Beta Rp 0 guardrails when unset
if (process.env.ENABLE_CRON === undefined) process.env.ENABLE_CRON = 'false';
if (process.env.MONETIZATION_ENABLED === undefined) process.env.MONETIZATION_ENABLED = 'false';

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number.parseInt(process.env.PORT || '3004', 10);
const dev = process.env.NODE_ENV !== 'production';

const BACKEND_EXACT_PATHS = new Set(['/health', '/ready', '/live', '/metrics']);
const BACKEND_PREFIXES = [
  '/api/v1',
  '/api/v2',
  '/api/dashboard',
  '/api/public',
  '/api/audit',
  '/enterprise',
];

function isBackendPath(pathname) {
  if (BACKEND_EXACT_PATHS.has(pathname)) return true;
  return BACKEND_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

const { validateIndexNowKey } = require('./backend/utils/indexNow');

async function startUnifiedServer() {
  const backendApp = require('./backend/server');
  const { ensureSchema } = require('./backend/repositories');

  await ensureSchema();
  await require('./backend/services/verifiedEntityService').seed();
  await require('./backend/services/authService').ensurePrimaryAdmin();

  const nextModulePath = require.resolve('next', {
    paths: [__dirname, path.join(__dirname, 'dashboard')],
  });
  const next = require(nextModulePath);

  const nextApp = next({
    dev,
    dir: path.resolve(__dirname, 'dashboard'),
    hostname: HOST,
    port: PORT,
  });
  await nextApp.prepare();
  const nextHandler = nextApp.getRequestHandler();

  const indexNowKey = validateIndexNowKey(process.env.INDEXNOW_KEY);

  const server = http.createServer((req, res) => {
    let pathname = '/';
    try {
      pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname;
    } catch {
      pathname = '/';
    }

    if (indexNowKey && req.method === 'GET' && pathname === `/${indexNowKey}.txt`) {
      res.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      });
      res.end(indexNowKey);
      return;
    }

    if (isBackendPath(pathname)) {
      return backendApp(req, res);
    }
    return nextHandler(req, res);
  });

  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORT, HOST, () => {
      server.off('error', reject);
      resolve();
    });
  });

  console.log(
    `[SELIDIKI] Unified Beta Rp 0 server listening on http://${HOST}:${PORT} (env=${process.env.NODE_ENV || 'development'}, cron=${process.env.ENABLE_CRON}, monetization=${process.env.MONETIZATION_ENABLED})`
  );

  const shutdown = (signal) => {
    console.log(`[SELIDIKI] Received ${signal}, shutting down gracefully...`);
    const drainWhatsApp = require('./backend/services/whatsappWebhookService').shutdown();
    server.close(async () => {
      await drainWhatsApp;
      const knex = require('./backend/db/knex');
      Promise.resolve(knex.destroy?.())
        .catch(() => {})
        .finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 8000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  return { server, nextApp };
}

if (require.main === module) {
  startUnifiedServer().catch((err) => {
    console.error('[SELIDIKI] Fatal startup error:', err?.message || err);
    process.exit(1);
  });
}

module.exports = { startUnifiedServer, isBackendPath };
