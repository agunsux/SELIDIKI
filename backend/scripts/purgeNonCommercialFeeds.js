#!/usr/bin/env node
'use strict';

/**
 * SELIDIKI v1.13 — Purge Non-Commercial Threat-Intel Rows (`npm run purge:noncommercial`)
 *
 * Safely deletes entities and sync_runs originating strictly from feeds flagged
 * `commercialAllowed: false` in `ThreatFeedSyncService.FEED_LICENSE_REGISTRY`.
 *
 * Never touches: ojk_satgas_pasti, bappebti_illegal, phishtank, cert_pl_phishing,
 * community, curated_seed, social_public_x, verified_entities, fraud_reports,
 * waitlist_entries, blog_posts, users, or user_sessions.
 *
 * Usage:
 *   node backend/scripts/purgeNonCommercialFeeds.js --dry-run
 *   node backend/scripts/purgeNonCommercialFeeds.js --vacuum
 */

const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');

function loadEnv() {
  const repoRoot = path.resolve(__dirname, '../..');
  for (const p of [
    process.env.ENV_FILE ? path.resolve(process.env.ENV_FILE) : null,
    path.join(repoRoot, '.env.production'),
    path.join(repoRoot, '.env'),
    path.resolve(__dirname, '../.env'),
  ].filter(Boolean)) {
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

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const shouldVacuum = args.includes('--vacuum') && !dryRun;

  await repositories.ensureSchema();
  const targets = ThreatFeedSyncService.NON_COMMERCIAL_SOURCES;
  const result = await repositories.threatIntelRepo.purgeNonCommercialSources(targets, { dryRun });

  if (shouldVacuum) {
    result.maintenance = await repositories.threatIntelRepo.vacuumAndCheckpoint();
  }

  console.log('[SELIDIKI purge:noncommercial]', JSON.stringify(result, null, 2));
}

main()
  .catch((err) => {
    console.error('[SELIDIKI purge:noncommercial] Error:', err?.message || err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.resolve(knex.destroy?.()).catch(() => {});
  });
