#!/usr/bin/env node
'use strict';

/**
 * SELIDIKI v1.4 — OJK Satgas PASTI Importer CLI (CSV / JSON / Extracted PDF Text)
 *
 * Imports official OJK Satgas PASTI releases directly into SQLite (and optionally merges
 * them into backend/seeds/ojk_satgas_pasti.json for future deployments).
 *
 * Usage:
 *   node backend/scripts/importOjkSatgasPasti.js --file ./rilis_ojk.csv --category pinjol_ilegal --release "2026-12"
 *   node backend/scripts/importOjkSatgasPasti.js --file ./rilis_ojk.txt --category investasi_ilegal --write-seed
 */

const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');

const repoRoot = path.resolve(__dirname, '../..');
for (const p of [path.join(repoRoot, '.env.production'), path.join(repoRoot, '.env')]) {
  if (fs.existsSync(p)) {
    dotenv.config({ path: p, override: false });
    break;
  }
}

const repositories = require('../repositories');
const ThreatFeedSyncService = require('../services/threatFeedSyncService');
const knex = require('../db/knex');

function parseArgs(argv) {
  const args = { category: 'pinjol_ilegal', release: 'OJK Satgas PASTI', writeSeed: false, file: null };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--file' && argv[i + 1]) args.file = path.resolve(argv[++i]);
    else if (a === '--category' && argv[i + 1]) args.category = argv[++i];
    else if (a === '--release' && argv[i + 1]) args.release = argv[++i];
    else if (a === '--write-seed') args.writeSeed = true;
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.file || !fs.existsSync(args.file)) {
    console.error('Usage: node backend/scripts/importOjkSatgasPasti.js --file <path.csv|json|txt> [--category pinjol_ilegal|investasi_ilegal|gadai_ilegal] [--release "2026-12"] [--write-seed]');
    process.exit(1);
  }

  await repositories.ensureSchema();
  const items = ThreatFeedSyncService.loadOjkItemsFromFile(args.file, { defaultCategory: args.category })
    .map((item) => ({
      ...item,
      releasePeriod: item.releasePeriod || args.release,
      sourceRef: item.sourceRef || `OJK Satgas PASTI (${args.release})`,
    }));

  if (args.writeSeed) {
    const seedPath = path.resolve(__dirname, '../seeds/ojk_satgas_pasti.json');
    const existingSeed = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
    const existingNames = new Set((existingSeed.items || []).map((i) => String(i.name || '').toLowerCase().trim()));
    let added = 0;
    for (const item of items) {
      const key = String(item.name || '').toLowerCase().trim();
      if (key && !existingNames.has(key)) {
        existingSeed.items.push(item);
        existingNames.add(key);
        added++;
      }
    }
    fs.writeFileSync(seedPath, JSON.stringify(existingSeed, null, 2) + '\n');
    console.log(`[import:ojk] Merged ${added} new entities into backend/seeds/ojk_satgas_pasti.json`);
  }

  const parsed = ThreatFeedSyncService.parseOjkSatgasItems(items, {
    defaultCategory: args.category,
    defaultRelease: `OJK Satgas PASTI (${args.release})`,
  });
  const result = await repositories.threatIntelRepo.upsertThreatEntitiesBatch(parsed.records);
  await repositories.threatIntelRepo.recordSyncRun({
    sourceName: 'ojk_satgas_pasti',
    sourceLabel: 'OJK Satgas PASTI',
    feedUrl: `cli:${path.basename(args.file)}`,
    status: 'SUCCESS',
    recordsFetched: parsed.fetched,
    recordsIngested: result.ingested,
    recordsUpdated: result.updated,
    recordsSkipped: result.skipped,
    durationMs: 0,
    startedAt: new Date().toISOString(),
  });

  console.log('[import:ojk] Import complete:', { fetched: parsed.fetched, ...result });
}

main()
  .catch((err) => {
    console.error('[import:ojk] Failed:', err?.message || err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.resolve(knex.destroy?.()).catch(() => {});
  });
