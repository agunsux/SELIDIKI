const logger = require('../utils/logger');
const { validateCorsOrigins } = require('../utils/corsOrigins');

function verifyProdEnv(env = process.env, { warn = true } = {}) {
  const missing = [];
  if ((env.ENTITY_HMAC_SECRET?.trim().length || 0) < 32) missing.push('ENTITY_HMAC_SECRET (minimum 32 characters)');
  if (!env.JWT_SECRET?.trim()) missing.push('JWT_SECRET');
  if (!validateCorsOrigins(env.CORS_ORIGIN)) {
    missing.push('CORS_ORIGIN (comma-separated explicit http/https origins, no wildcards)');
  }
  if (!env.PILOT_API_KEYS?.split(',').some(key => key.trim()) && !env.SUPABASE_JWT_SECRET?.trim()) {
    missing.push('PILOT_API_KEYS or SUPABASE_JWT_SECRET');
  }

  // Optional bot channels: fail fast if partially configured, otherwise allow boot gracefully
  const hasTelegramToken = Boolean(env.TELEGRAM_BOT_TOKEN?.trim());
  if (hasTelegramToken && !env.TELEGRAM_WEBHOOK_SECRET?.trim()) {
    missing.push('TELEGRAM_WEBHOOK_SECRET (required when TELEGRAM_BOT_TOKEN is set)');
  }

  const hasWhatsAppToken = Boolean(env.WHATSAPP_ACCESS_TOKEN?.trim());
  if (hasWhatsAppToken) {
    if (!env.WHATSAPP_APP_SECRET?.trim()) {
      missing.push('WHATSAPP_APP_SECRET (required when WHATSAPP_ACCESS_TOKEN is set)');
    }
    if (!env.WHATSAPP_VERIFY_TOKEN?.trim()) {
      missing.push('WHATSAPP_VERIFY_TOKEN (required when WHATSAPP_ACCESS_TOKEN is set)');
    }
    if (!env.WHATSAPP_PHONE_NUMBER_ID?.trim()) {
      missing.push('WHATSAPP_PHONE_NUMBER_ID (required when WHATSAPP_ACCESS_TOKEN is set)');
    }
  }

  if (missing.length) throw new Error(`Invalid production environment: ${missing.join(', ')}`);
  if (warn && !env.BANK_VALIDATION_API_KEY?.trim()) {
    logger.warn('BANK_VALIDATION_API_KEY is unset; bank validation is in fallback mode (nameValidated: false)');
  }
  if (warn && !hasTelegramToken) {
    logger.info('TELEGRAM_BOT_TOKEN is unset; Telegram webhook channel disabled');
  }
  if (warn && !hasWhatsAppToken) {
    logger.info('WHATSAPP_ACCESS_TOKEN is unset; WhatsApp Cloud API webhook channel disabled');
  }
}

if (require.main === module) {
  try {
    verifyProdEnv(process.env, { warn: !process.argv.includes('--check-only') });
  } catch (err) {
    logger.error(err.message);
    process.exitCode = 1;
  }
}

module.exports = verifyProdEnv;