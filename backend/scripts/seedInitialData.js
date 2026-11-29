const fs = require('node:fs/promises');
const path = require('node:path');
if (require.main === module) require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const ReportService = require('../services/reportService');

const seedsDir = path.resolve(__dirname, '../seeds');

async function seedInitialData(localFile) {
  if (localFile && !/^[a-zA-Z0-9_-]+\.local\.json$/.test(localFile)) {
    throw new Error('Use a .local.json filename inside backend/seeds for curated data');
  }
  if (!localFile && process.env.NODE_ENV === 'production') throw new Error('Demo seeding is disabled in production');
  const cases = JSON.parse(await fs.readFile(path.join(seedsDir, localFile || 'demo_cases.json'), 'utf8'));
  return ReportService.seedInitialCases(cases, { synthetic: !localFile });
}

if (require.main === module) {
  const args = process.argv.slice(2);
  (async () => {
    try {
      if (args.length && !(args.length === 2 && args[0] === '--local' && args[1])) {
        throw new Error('Usage: node scripts/seedInitialData.js [--local <name>.local.json]');
      }
      if (process.env.NODE_ENV === 'production') require('./verifyProdEnv')();
      console.log(JSON.stringify(await seedInitialData(args[1])));
    } catch {
      // Do not print source data or database query parameters.
      console.error('Seed failed. Check arguments, seed format, environment, and SQLite permissions.');
      process.exitCode = 1;
    } finally {
      await require('../db/knex').destroy();
    }
  })();
}

module.exports = seedInitialData;