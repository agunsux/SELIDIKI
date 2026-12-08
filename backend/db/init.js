// backend/db/init.js
/**
 * Additive DB initialization for the SELIDIKI SQLite backend.
 * Creates all core & hardening tables if they do not exist without dropping existing data.
 */
const knex = require('./knex');
const { ensureHardeningSchema } = require('./sqliteMigrations');

async function main() {
  try {
    await ensureHardeningSchema(knex);
    await require('../services/verifiedEntityService').seed();
    console.log('Database initialized successfully');
  } catch (err) {
    console.error('Error during DB init:', err);
    process.exitCode = 1;
  } finally {
    await knex.destroy();
  }
}

if (require.main === module) {
  main();
}

module.exports = { ensureHardeningSchema };
