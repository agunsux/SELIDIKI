const { botRepo } = require('../repositories');
const ApiKeyService = require('./apiKeyService');
const BotAssistantService = require('./botAssistantService');
const TelegramBotService = require('./telegramBotService');

const keys = [
  'WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_VERIFY_TOKEN',
  'WHATSAPP_APP_SECRET', 'NEXT_PUBLIC_WA_BOT_NUMBER', 'WHATSAPP_FREE_MONTHLY_LIMIT',
];
const extraKeys = [
  'WHATSAPP_GLOBAL_MONTHLY_LIMIT', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_WEBHOOK_SECRET',
  'NEXT_PUBLIC_TELEGRAM_BOT_USERNAME',
];

async function status(now = new Date()) {
  const config = Object.fromEntries(keys.map((key) => [key, process.env[key]?.trim() ? 'SET' : 'MISSING']));
  const channelConfig = Object.fromEntries(extraKeys.map((key) => [key, process.env[key]?.trim() ? 'SET' : 'MISSING']));
  const globalLimit = BotAssistantService.getWhatsAppGlobalHardCap();
  const metrics = await botRepo.getWhatsAppMonitor(
    `${now.toISOString().slice(0, 10)}T00:00:00.000Z`,
    ApiKeyService.getCurrentBillingPeriod(now),
    { globalLimit }
  );
  const telegram = {
    configured: TelegramBotService.isConfigured(),
    webhookSecretConfigured: Boolean((process.env.TELEGRAM_WEBHOOK_SECRET || '').trim()),
    username: TelegramBotService.getPublicUsername(),
    month: metrics.telegramMonth ?? 0,
  };
  return { config, channelConfig, metrics, telegram };
}

module.exports = { status };