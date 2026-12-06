// services/botTransportService.js
/**
 * BotTransportService — Outbound HTTP transport for Telegram Bot API & WhatsApp Cloud API.
 *
 * - Uses native Node 20+ fetch (zero heavy bot SDKs, zero background polling loops)
 * - Dependency-injectable fetchImpl for deterministic offline tests
 * - 8-second AbortSignal timeout; never logs tokens, chat IDs, or phone numbers
 */
const logger = require('../utils/logger');

const OUTBOUND_TIMEOUT_MS = 8000;
let activeFetch = (...args) => globalThis.fetch(...args);

class BotTransportService {
  static setFetchImpl(fn) {
    activeFetch = typeof fn === 'function' ? fn : (...args) => globalThis.fetch(...args);
  }

  static resetFetchImpl() {
    activeFetch = (...args) => globalThis.fetch(...args);
  }

  static async sendTelegramMessage(chatId, text, { token, fetchImpl } = {}) {
    const resolvedToken = (token || process.env.TELEGRAM_BOT_TOKEN || '').trim();
    if (!resolvedToken) {
      return { ok: false, skipped: true, reason: 'TELEGRAM_BOT_TOKEN_UNSET' };
    }

    const runFetch = fetchImpl || activeFetch;
    const url = `https://api.telegram.org/bot${resolvedToken}/sendMessage`;

    try {
      const response = await runFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: String(text || ''),
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
      });

      if (!response.ok) {
        logger.warn('telegram_send_failed', { status: response.status });
        return { ok: false, status: response.status };
      }
      return { ok: true, status: response.status };
    } catch (err) {
      logger.warn('telegram_send_error', { error: err?.name || 'fetch_error' });
      return { ok: false, error: err?.name || 'fetch_error' };
    }
  }

  static async sendWhatsAppText(to, text, { accessToken, phoneNumberId, fetchImpl } = {}) {
    const resolvedToken = (accessToken || process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
    const resolvedPhoneId = (phoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
    if (!resolvedToken || !resolvedPhoneId) {
      return { ok: false, skipped: true, reason: 'WHATSAPP_CREDENTIALS_UNSET' };
    }

    const runFetch = fetchImpl || activeFetch;
    const url = `https://graph.facebook.com/v25.0/${encodeURIComponent(resolvedPhoneId)}/messages`;

    try {
      const response = await runFetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resolvedToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: String(to),
          type: 'text',
          text: {
            preview_url: false,
            body: String(text || ''),
          },
        }),
        signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
        redirect: 'error',
      });

      if (!response.ok) {
        logger.warn('whatsapp_send_failed', { status: response.status });
        return { ok: false, status: response.status };
      }
      return { ok: true, status: response.status };
    } catch (err) {
      logger.warn('whatsapp_send_error', { error: err?.name || 'fetch_error' });
      return { ok: false, error: err?.name || 'fetch_error' };
    }
  }
}

module.exports = BotTransportService;
