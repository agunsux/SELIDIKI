#!/usr/bin/env node
// scripts/setupTelegramWebhook.js
/**
 * One-command helper to register SELIDIKI Telegram Bot webhook.
 * Reads TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, and API_PUBLIC_URL from env.
 * Never prints tokens or secrets.
 */
const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

async function registerTelegramWebhook(env = process.env, fetchImpl = globalThis.fetch) {
  const token = (env.TELEGRAM_BOT_TOKEN || '').trim();
  const secret = (env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  const apiBase = (env.API_PUBLIC_URL || '').trim().replace(/\/+$/, '');

  if (!token) throw new Error('TELEGRAM_BOT_TOKEN wajib diisi.');
  if (!secret || secret.length < 16) {
    throw new Error('TELEGRAM_WEBHOOK_SECRET wajib diisi (minimal 16 karakter).');
  }
  if (!/^https:\/\/[^\s]+$/i.test(apiBase)) {
    throw new Error('API_PUBLIC_URL wajib berupa URL HTTPS (contoh: https://selidiki-api-id.fly.dev).');
  }

  const webhookUrl = `${apiBase}/api/v1/webhooks/telegram`;
  const endpoint = `https://api.telegram.org/bot${token}/setWebhook`;

  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: webhookUrl,
      secret_token: secret,
      allowed_updates: ['message', 'edited_message'],
      drop_pending_updates: false,
    }),
    signal: AbortSignal.timeout(10000),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.ok !== true) {
    throw new Error(`Telegram setWebhook gagal (HTTP ${response.status}): ${payload.description || 'unknown error'}`);
  }

  return {
    ok: true,
    webhookUrl,
    description: payload.description || 'Webhook registered',
  };
}

if (require.main === module) {
  registerTelegramWebhook()
    .then((result) => {
      console.log(JSON.stringify(result));
    })
    .catch((err) => {
      console.error(err.message);
      process.exitCode = 1;
    });
}

module.exports = { registerTelegramWebhook };
