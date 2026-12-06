const { botRepo } = require('../repositories');
const ApiKeyService = require('./apiKeyService');

const keys = [
  'WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_VERIFY_TOKEN',
  'WHATSAPP_APP_SECRET', 'NEXT_PUBLIC_WA_BOT_NUMBER', 'WHATSAPP_FREE_MONTHLY_LIMIT',
];

async function status(now = new Date()) {
  const config = Object.fromEntries(keys.map((key) => [key, process.env[key]?.trim() ? 'SET' : 'MISSING']));
  const metrics = await botRepo.getWhatsAppMonitor(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`, ApiKeyService.getCurrentBillingPeriod(now));
  return { config, metrics };
}

module.exports = { status };