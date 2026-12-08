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
  const args = { release: null, writeSeed: false, dryRun: false, file: null, source: 'ojk_satgas_pasti' };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--file' && argv[i + 1]) args.file = path.resolve(argv[++i]);
    else if (a === '--category' && argv[i + 1]) args.category = argv[++i];
    else if (a === '--release' && argv[i + 1]) args.release = argv[++i];
    else if (a === '--source' && argv[i + 1]) args.source = argv[++i];
    else if (a === '--reference' && argv[i + 1]) args.reference = argv[++i];
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--attachment-urls') args.attachmentUrls = true;
    else if (a === '--write-seed') args.writeSeed = true;
    else throw new Error(`Invalid argument: ${a}`);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.file || !fs.existsSync(args.file)) {
    console.error('Usage: node backend/scripts/importOjkSatgasPasti.js --file <file.pdf|csv|json|txt> --release <period> --reference <official https URL> [--source ojk_satgas_pasti|bappebti_illegal] [--category <category>] [--dry-run|--write-seed]');
    process.exit(1);
  }

  const config = new Map([
    ['ojk_satgas_pasti', ['ojk.go.id', 'OJK Satgas PASTI', ['pinjol_ilegal', 'investasi_ilegal', 'gadai_ilegal']]],
    ['bappebti_illegal', ['bappebti.go.id', 'Bappebti / Kemendag', ['pbk_ilegal']]],
  ]).get(args.source);
  const reference = new URL(args.reference);
  if (!config || reference.protocol !== 'https:' || reference.username || reference.password || reference.port ||
      !(reference.hostname === config[0] || reference.hostname.endsWith(`.${config[0]}`)) ||
      !args.release || (args.dryRun && args.writeSeed)) throw new Error('Official reference and release required; use one write mode');
  args.category ||= config[2][0];
  if (!config[2].includes(args.category)) throw new Error('Category does not match source');
  const items = ThreatFeedSyncService.loadOjkItemsFromFile(args.file, { defaultCategory: args.category, sourceReference: reference.href, attachmentUrls: args.attachmentUrls })
    .map((item) => ({
      ...item,
      category: config[2].includes(item.category) ? item.category : args.category,
      releasePeriod: args.release,
      source_reference: reference.href,
    }));

  const parsed = ThreatFeedSyncService.parseOjkSatgasItems(items, { defaultCategory: args.category, sourceName: args.source });
  if (!parsed.records.length) throw new Error('No eligible indicators');
  if (args.dryRun) {
    console.log('[import] Reviewed input:', { fetched: parsed.fetched, indicators: parsed.records.length });
    return;
  }

  if (args.writeSeed) {
    const seedPath = path.resolve(__dirname, '../seeds', `${args.source}.json`);
    const existingSeed = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
    const { evidenceUrl } = require('../utils/regulatoryAttachment');
    const keyOf = (i) => JSON.stringify([i.category, String(i.name || '').toLowerCase().trim(),
      [...new Set([...(i.urls || []), ...(i.domains || []), i.domain, i.url].filter(Boolean)
        .map((u) => evidenceUrl(u)?.canonical).filter(Boolean))].sort()]);
    const existingKeys = new Set([...existingSeed.items, ...(existingSeed.url_indicators || [])].map(keyOf));
    let added = 0;
    for (const item of items) {
      const key = keyOf(item);
      if (!existingKeys.has(key) && ThreatFeedSyncService.parseOjkSatgasItems([item], { defaultCategory: args.category, sourceName: args.source }).records.length) {
        const records = args.source === 'ojk_satgas_pasti' && !item.name ? (existingSeed.url_indicators ||= []) : existingSeed.items;
        records.push(item);
        existingKeys.add(key);
        added++;
      }
    }
    fs.writeFileSync(seedPath, JSON.stringify(existingSeed, null, 2) + '\n');
    console.log(`[import] Merged ${added} records into ${path.basename(seedPath)}; review and commit the diff`);
    return;
  }

  await repositories.ensureSchema();
  const result = await repositories.threatIntelRepo.upsertThreatEntitiesBatch(parsed.records);
  await repositories.threatIntelRepo.recordSyncRun({
    sourceName: args.source,
    sourceLabel: config[1],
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
