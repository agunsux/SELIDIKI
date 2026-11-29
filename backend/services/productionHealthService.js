const { checkSqliteWal } = require('../repositories');
const { paidApiCallsEnabled } = require('../config/paidApiCalls');
const { version } = require('../package.json');

async function getHealth() {
  const walOk = await checkSqliteWal().catch(() => false);
  return {
    status: walOk ? 'ok' : 'unavailable',
    version,
    db: walOk ? 'wal_ok' : 'wal_unavailable',
    bankValidationEnabled: paidApiCallsEnabled(),
    timestamp: new Date().toISOString(),
  };
}

module.exports = { getHealth };