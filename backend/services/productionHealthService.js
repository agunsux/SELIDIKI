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
    telegramBotEnabled: Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim()),
    whatsappBotEnabled: Boolean(
      process.env.WHATSAPP_ACCESS_TOKEN?.trim() && process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
    ),
    timestamp: new Date().toISOString(),
  };
}

module.exports = { getHealth };