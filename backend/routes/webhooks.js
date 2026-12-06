// routes/webhooks.js
/**
 * SELIDIKI Webhook Entry Points — Telegram Bot API & WhatsApp Cloud API
 *
 * Strictly enforces: routes -> services -> repositories -> database
 * Zero direct repository or database imports.
 * Webhook-only (zero polling loops) for Fly.io auto_stop_machines = "suspend" compatibility.
 */
const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const BotAssistantService = require('../services/botAssistantService');
const BotTransportService = require('../services/botTransportService');

const router = express.Router();

const webhookLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: () => parseInt(process.env.WEBHOOK_RATE_LIMIT_MAX || '180', 10),
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      error: 'RATE_LIMITED',
      message: 'Terlalu banyak permintaan webhook. Coba lagi sebentar lagi.',
      statusCode: 429,
    });
  },
});

router.use(webhookLimiter);

function timingSafeCompare(candidate, expected) {
  if (typeof candidate !== 'string' || typeof expected !== 'string') return false;
  const a = Buffer.from(candidate, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * POST /api/v1/webhooks/telegram
 * Receives Telegram Bot API updates (text, caption, forwarded messages, and unsupported media).
 */
router.post('/telegram', async (req, res, next) => {
  try {
    const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
    if (!botToken) {
      return res.status(503).json({
        error: 'BOT_CHANNEL_DISABLED',
        message: 'Kanal Bot Telegram belum dikonfigurasi.',
        statusCode: 503,
      });
    }

    const expectedSecret = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
    if (process.env.NODE_ENV === 'production' && !expectedSecret) {
      return res.status(503).json({
        error: 'BOT_CHANNEL_DISABLED',
        message: 'TELEGRAM_WEBHOOK_SECRET wajib dikonfigurasi di produksi.',
        statusCode: 503,
      });
    }

    if (expectedSecret) {
      const providedSecret = String(req.headers['x-telegram-bot-api-secret-token'] || '');
      if (!timingSafeCompare(providedSecret, expectedSecret)) {
        return res.status(401).json({
          error: 'WEBHOOK_UNAUTHORIZED',
          message: 'Secret token webhook Telegram tidak valid.',
          statusCode: 401,
        });
      }
    }

    const update = req.body && typeof req.body === 'object' ? req.body : {};
    const message = update.message || update.edited_message;
    if (!message || !message.chat || message.chat.id === undefined || message.chat.id === null) {
      return res.status(200).json({ ok: true, ignored: true });
    }

    const text =
      typeof message.text === 'string'
        ? message.text
        : typeof message.caption === 'string'
          ? message.caption
          : null;

    const hasMedia = Boolean(
      message.photo ||
        message.document ||
        message.audio ||
        message.voice ||
        message.video ||
        message.video_note ||
        message.sticker
    );

    if (text === null && !hasMedia) {
      return res.status(200).json({ ok: true, ignored: true });
    }

    const eventId =
      update.update_id !== undefined && update.update_id !== null
        ? String(update.update_id)
        : String(message.message_id || '');
    if (!eventId) {
      return res.status(200).json({ ok: true, ignored: true });
    }

    const senderId = String(message.from?.id ?? message.chat.id);
    const outcome = await BotAssistantService.handleIncoming({
      channel: 'TELEGRAM',
      senderId,
      eventId,
      text: text || '',
      isUnsupportedMedia: text === null && hasMedia,
    });

    if (outcome.handled && outcome.replyText) {
      await BotTransportService.sendTelegramMessage(message.chat.id, outcome.replyText);
    }

    return res.status(200).json({
      ok: true,
      duplicate: Boolean(outcome.duplicate),
      actionType: outcome.actionType || null,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/v1/webhooks/whatsapp
 * Meta WhatsApp Cloud API challenge verification endpoint.
 */
router.get('/whatsapp', (req, res) => {
  const mode = String(req.query['hub.mode'] || '');
  const verifyToken = String(req.query['hub.verify_token'] || '');
  const challenge = req.query['hub.challenge'];
  const expectedToken = (process.env.WHATSAPP_VERIFY_TOKEN || '').trim();

  if (
    mode === 'subscribe' &&
    expectedToken &&
    typeof challenge === 'string' &&
    timingSafeCompare(verifyToken, expectedToken)
  ) {
    return res.status(200).type('text/plain').send(challenge);
  }

  return res.status(403).json({
    error: 'WEBHOOK_VERIFICATION_FAILED',
    message: 'Verifikasi webhook WhatsApp gagal.',
    statusCode: 403,
  });
});

/**
 * POST /api/v1/webhooks/whatsapp
 * Receives Meta WhatsApp Cloud API message webhooks with strict HMAC-SHA256 verification.
 */
router.post('/whatsapp', async (req, res, next) => {
  try {
    const accessToken = (process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
    const phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
    if (!accessToken || !phoneNumberId) {
      return res.status(503).json({
        error: 'BOT_CHANNEL_DISABLED',
        message: 'Kanal WhatsApp Cloud API belum dikonfigurasi.',
        statusCode: 503,
      });
    }

    const appSecret = (process.env.WHATSAPP_APP_SECRET || '').trim();
    if (!appSecret) {
      return res.status(503).json({
        error: 'BOT_CHANNEL_DISABLED',
        message: 'WHATSAPP_APP_SECRET belum dikonfigurasi.',
        statusCode: 503,
      });
    }

    const signatureHeader = String(req.headers['x-hub-signature-256'] || '');
    const rawBuffer = Buffer.isBuffer(req.rawBody)
      ? req.rawBody
      : Buffer.from(JSON.stringify(req.body || {}), 'utf8');
    const expectedSignature = `sha256=${crypto
      .createHmac('sha256', appSecret)
      .update(rawBuffer)
      .digest('hex')}`;

    if (!timingSafeCompare(signatureHeader, expectedSignature)) {
      return res.status(401).json({
        error: 'WEBHOOK_SIGNATURE_INVALID',
        message: 'Tanda tangan webhook WhatsApp tidak valid.',
        statusCode: 401,
      });
    }

    const payload = req.body && typeof req.body === 'object' ? req.body : {};
    const entries = Array.isArray(payload.entry) ? payload.entry : [];
    const incomingMessages = [];

    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        const value = change?.value;
        if (Array.isArray(value?.messages) && value.messages.length > 0) {
          incomingMessages.push(...value.messages);
        }
      }
    }

    if (incomingMessages.length === 0) {
      return res.status(200).json({ ok: true, ignored: true });
    }

    let processed = 0;
    let duplicates = 0;

    for (const msg of incomingMessages) {
      if (!msg || !msg.from || !msg.id) continue;

      let text = '';
      let isUnsupportedMedia = false;

      if (msg.type === 'text') {
        text = typeof msg.text?.body === 'string' ? msg.text.body : '';
      } else if (['image', 'audio', 'voice', 'document', 'video', 'sticker'].includes(msg.type)) {
        const caption = typeof msg[msg.type]?.caption === 'string' ? msg[msg.type].caption : '';
        if (caption.trim()) {
          text = caption;
        } else {
          isUnsupportedMedia = true;
        }
      } else {
        continue;
      }

      const outcome = await BotAssistantService.handleIncoming({
        channel: 'WHATSAPP',
        senderId: msg.from,
        eventId: msg.id,
        text,
        isUnsupportedMedia,
      });

      if (outcome.duplicate) {
        duplicates++;
        continue;
      }

      if (outcome.handled && outcome.replyText) {
        await BotTransportService.sendWhatsAppText(msg.from, outcome.replyText);
        processed++;
      }
    }

    return res.status(200).json({ ok: true, processed, duplicates });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
