#!/usr/bin/env node
'use strict';

/**
 * SELIDIKI v1.4 — Free Threat-Intel Sync CLI (`npm run sync:feeds`)
 *
 * Syncs commercial-safe free sources (OJK Satgas PASTI, Bappebti, PhishTank, CERT.PL)
 * into local SQLite WAL. Non-commercial feeds are skipped unless ALLOW_NONCOMMERCIAL_FEEDS=true.
 * Safe to run on-demand on VPS or via CI without touching PM2 processes or printing secrets.
 *
 * Usage:
 *   npm run sync:feeds
 *   node backend/scripts/syncFeeds.js --sources=ojk_satgas_pasti,openphish
 */

const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');

function loadEnv() {
  const repoRoot = path.resolve(__dirname, '../..');
  const candidates = [];
  if (process.env.ENV_FILE) candidates.push(path.resolve(process.env.ENV_FILE));
  candidates.push(path.join(repoRoot, '.env.production'));
  candidates.push(path.join(repoRoot, '.env'));
  candidates.push(path.resolve(__dirname, '../.env'));

  for (const p of candidates) {
    if (fs.existsSync(p)) {
      dotenv.config({ path: p, override: false });
      return p;
    }
  }
  return null;
}

loadEnv();

const repositories = require('../repositories');
const ThreatFeedSyncService = require('../services/threatFeedSyncService');
const knex = require('../db/knex');

function parseArgs(argv) {
  const opts = {};
  for (const arg of argv.slice(2)) {
    if (arg.startsWith('--sources=')) {
      opts.sources = arg.slice('--sources='.length).split(',').map((s) => s.trim()).filter(Boolean);
    } else if (arg.startsWith('--ojk-file=')) {
      opts.ojkFilePath = path.resolve(arg.slice('--ojk-file='.length));
    }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv);
  await repositories.ensureSchema();

  console.log('[SELIDIKI sync:feeds] Starting free threat-intel synchronization...');
  const outcome = await ThreatFeedSyncService.syncAllFeeds(opts);

  for (const r of outcome.results) {
    console.log(
      `  - ${r.source.padEnd(18)} | status=${r.status.padEnd(7)} | fetched=${r.recordsFetched} | inserted=${r.recordsIngested} | updated=${r.recordsUpdated} | skipped=${r.recordsSkipped} | ${r.durationMs}ms${r.errorMessage ? ` | note=${r.errorMessage}` : ''}`
    );
  }

  const stats = await repositories.threatIntelRepo.getPublicStats();
  console.log('[SELIDIKI sync:feeds] Done.');
  console.log(
    JSON.stringify({
      sourcesSucceeded: `${outcome.sourcesSucceeded}/${outcome.sourcesAttempted}`,
      totalIngested: outcome.totalIngested,
      totalUpdated: outcome.totalUpdated,
      liveTotals: {
        total_indicators: stats.total_indicators,
        by_type: stats.by_type,
      },
    })
  );

  if (outcome.sourcesSucceeded === 0) {
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error('[SELIDIKI sync:feeds] Fatal error:', err?.message || err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.resolve(knex.destroy?.()).catch(() => {});
  });
