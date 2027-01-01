#!/usr/bin/env node
'use strict';

/**
 * SELIDIKI v1.15 — Curated Scam Reports Batch Importer CLI (JSON / CSV)
 *
 * Imports verified community/official reports (PHONE, BANK_ACCOUNT, URL_DOMAIN, ILLEGAL_ENTITY)
 * using strict normalization, keyed HMAC-SHA256 hashing, UU PDP masking, deduplication,
 * and moderation_audit_logs. ZERO raw PII is printed to stdout/stderr.
 *
 * Usage:
 *   node backend/scripts/importCuratedScamReports.js --file ./verified.json --dry-run
 *   node backend/scripts/importCuratedScamReports.js --file ./verified.csv --approve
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
const ScamDirectoryService = require('../services/scamDirectoryService');
const EntityNormalizer = require('../utils/entityNormalizer');
const knex = require('../db/knex');

function parseArgs(argv) {
  const args = { file: null, dryRun: false, approve: false, moderator: 'cli-admin' };
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--file' && argv[i + 1]) args.file = path.resolve(argv[++i]);
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--approve') args.approve = true;
    else if (a === '--moderator' && argv[i + 1]) args.moderator = String(argv[++i]).slice(0, 64);
    else throw new Error(`Argumen tidak dikenal: ${a}`);
  }
  return args;
}

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function loadItemsFromFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const raw = fs.readFileSync(filePath, 'utf8');
  if (ext === '.json') {
    const parsed = JSON.parse(raw);
    const items = Array.isArray(parsed) ? parsed : parsed.items;
    if (!Array.isArray(items)) {
      throw new Error('File JSON harus berupa array atau objek dengan field "items".');
    }
    return items;
  }
  if (ext === '.csv') {
    const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) return [];
    const headers = parseCsvLine(lines[0]).map((h) => h.trim());
    return lines.slice(1).map((line) => {
      const cols = parseCsvLine(line);
      const obj = {};
      headers.forEach((h, idx) => {
        obj[h] = cols[idx] ?? '';
      });
      if (typeof obj.autoApprove === 'string') {
        obj.autoApprove = obj.autoApprove.toLowerCase() === 'true' || obj.autoApprove === '1';
      }
      return obj;
    });
  }
  throw new Error('Format file harus .json atau .csv');
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.file || !fs.existsSync(args.file)) {
    console.error(
      'Usage: node backend/scripts/importCuratedScamReports.js --file <path.json|path.csv> [--dry-run] [--approve]'
    );
    process.exitCode = 1;
    return;
  }

  const items = loadItemsFromFile(args.file);
  if (items.length === 0) {
    console.log('[import:curated] File kosong (0 baris).');
    return;
  }

  if (args.dryRun) {
    let valid = 0;
    let invalid = 0;
    for (let i = 0; i < items.length; i += 1) {
      try {
        const row = items[i];
        const norm = EntityNormalizer.normalizeEntity({
          type: row.entityType || row.entity_type || row.type,
          value: String(row.rawValue ?? row.raw_value ?? row.value ?? ''),
          bankCode: row.bankCode || row.bank_code || null,
        });
        const masked = EntityNormalizer.formatDirectoryMask(norm.type, norm.canonical, norm.bankCode);
        valid += 1;
        console.log(`  [DRY-RUN] #${i + 1}: ${norm.type} -> ${masked}`);
      } catch (err) {
        invalid += 1;
        console.error(`  [DRY-RUN] #${i + 1}: INVALID (${err?.code || 'ERR'})`);
      }
    }
    console.log(JSON.stringify({ mode: 'dry-run', total: items.length, valid, invalid }));
    return;
  }

  await repositories.ensureSchema();
  const result = await ScamDirectoryService.bulkImport(items, {
    moderatorId: args.moderator,
    defaultAutoApprove: args.approve,
  });

  console.log('[import:curated] Selesai:', JSON.stringify(result));
  if (result.failed > 0 && result.inserted === 0 && result.duplicatesSkipped === 0) {
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error('[import:curated] Fatal:', EntityNormalizer.redactForLogs(err?.message || String(err)));
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.resolve(knex.destroy?.()).catch(() => {});
  });
