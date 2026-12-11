'use strict';

const { ensureSchema } = require('./repositories');
const verifiedEntityService = require('./services/verifiedEntityService');
const authService = require('./services/authService');

async function prepareStartupDb({ skipBootstrap = /^(true|1)$/i.test(process.env.SKIP_STARTUP_DB_BOOTSTRAP || '') } = {}) {
  await ensureSchema({ readOnly: skipBootstrap });
  if (skipBootstrap) return 'skipped (schema validated read-only)';

  await verifiedEntityService.seed();
  await authService.ensurePrimaryAdmin();
  return 'checked (bootstrap only if needed)';
}

module.exports = { prepareStartupDb };