// services/botAssistantService.js
/**
 * BotAssistantService — Channel-Agnostic Orchestrator ("2 Pintu, 1 Otak")
 *
 * Reuses EntityCheckService and ScamAnalyzerService directly in-process (zero self-HTTP).
 * Enforces:
 *  - Strict webhook event deduplication via BotRepository.claimEventOnce
 *  - UU PDP data minimization (HMAC-SHA256 sender_hash only; never logs raw senderId)
 *  - Per-channel monthly quota limits (WHATSAPP_FREE_MONTHLY_LIMIT, TELEGRAM_MONTHLY_LIMIT)
 *  - Smart auto-routing: direct bank/e-wallet -> direct phone -> forwarded/free-form chat (+ up to 2 entity checks)
 */
const { botRepo } = require('../repositories');
const EntityCheckService = require('./entityCheckService');
const ScamAnalyzerService = require('./scamAnalyzerService');
const ApiKeyService = require('./apiKeyService');
const QuotaGuardService = require('./quotaGuardService');
const EntityNormalizer = require('../utils/entityNormalizer');
const WhatsAppReply = require('./whatsappReplyService');
const {
  resolvePublicSiteUrl,
  formatHelpReply,
  formatUnsupportedMediaReply,
  formatQuotaBlockedReply,
  formatEntityReply,
  formatChatAnalysisReply,
} = require('../utils/botReplyFormatter');

const MAX_SCAN_TEXT_LENGTH = 10000;
const HELP_PATTERN = /^(?:\/(?:start|help)(?:@[a-zA-Z0-9_]+)?|help|menu|halo|bantuan|hai|hello|hi|p|tes|test)[!.?\s]*$/i;

const DIRECT_BANK_REGEX =
  /^(?:cek\s+)?(?:bank\s+)?(BCA|BRI|BNI|MANDIRI|BSI|BTN|CIMB(?:\s+NIAGA)?|PERMATA|SEABANK|JAGO|NEO(?:BANK)?|BLU|DANAMON|OCBC(?:\s+NISP)?|PANIN|MEGA|DANA|OVO|GOPAY|GO-PAY|SHOPEEPAY|SPAY|LINKAJA|ISAKU|SAKU)[\s:\-]+([0-9][0-9\s\-\.\(\)]{4,24}[0-9])$/i;

const DIRECT_PHONE_REGEX = /^(?:cek\s+)?((?:\+62|62|0)[2-9][0-9\s\-\.\(\)]{6,18}[0-9])$/i;

function parsePositiveInt(raw, fallback) {
  const parsed = Number.parseInt(String(raw ?? ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function getChannelMonthlyLimit(channel) {
  if (String(channel).toUpperCase() === 'WHATSAPP') {
    return parsePositiveInt(process.env.WHATSAPP_FREE_MONTHLY_LIMIT, 5);
  }
  return parsePositiveInt(process.env.TELEGRAM_MONTHLY_LIMIT, 100);
}

/**
 * Detect whether a single short user message is a direct bank/e-wallet or phone lookup.
 * Returns null if the message should be routed to free-form scam text analysis.
 * @param {string} trimmedText
 */
function classifyDirectQuery(trimmedText) {
  if (!trimmedText || trimmedText.includes('\n') || trimmedText.length > 64) {
    return null;
  }

  const bankMatch = trimmedText.match(DIRECT_BANK_REGEX);
  if (bankMatch) {
    const rawBank = bankMatch[1];
    const rawDigits = bankMatch[2];
    try {
      const normalized = EntityNormalizer.normalizeBankAccount(rawDigits, rawBank);
      return {
        type: 'BANK_ACCOUNT',
        value: normalized.accountNumber,
        bankCode: normalized.bankCode,
      };
    } catch {
      // Fall through to chat analysis
    }
  }

  const phoneMatch = trimmedText.match(DIRECT_PHONE_REGEX);
  if (phoneMatch) {
    const rawPhone = phoneMatch[1];
    try {
      const normalized = EntityNormalizer.normalizePhone(rawPhone);
      return {
        type: 'PHONE',
        value: normalized.canonical,
        bankCode: null,
      };
    } catch {
      // Fall through to chat analysis
    }
  }

  return null;
}

class BotAssistantService {
  static classifyDirectQuery(text) {
    return classifyDirectQuery(String(text || '').trim());
  }

  static computeSenderHash(channel, senderId) {
    const normalizedChannel = String(channel || '').trim().toUpperCase();
    return EntityNormalizer.computeScopedHash(normalizedChannel, String(senderId));
  }

  static reserveWhatsAppSend(senderId, now = new Date()) {
    return botRepo.reserveWhatsAppSend({ senderHash: this.computeSenderHash('WHATSAPP', senderId), billingPeriod: ApiKeyService.getCurrentBillingPeriod(now), now });
  }

  /**
   * Handle an incoming Telegram or WhatsApp event.
   *
   * @param {{
   *   channel: 'TELEGRAM' | 'WHATSAPP',
   *   senderId: string | number,
   *   eventId: string | number,
   *   text?: string,
   *   isUnsupportedMedia?: boolean,
   *   now?: Date,
   * }} params
   * @returns {Promise<{ handled: boolean, duplicate: boolean, actionType: string|null, replyText: string|null }>}
   */
  static async handleIncoming({
    channel,
    senderId,
    eventId,
    text = '',
    isUnsupportedMedia = false,
    mediaType = null,
    isApk = false,
    now = new Date(),
  }) {
    const normalizedChannel = String(channel || '').trim().toUpperCase();
    if (!['TELEGRAM', 'WHATSAPP'].includes(normalizedChannel)) {
      return { handled: false, duplicate: false, actionType: null, replyText: null };
    }

    const isWhatsApp = normalizedChannel === 'WHATSAPP';
    // Preserve matching with existing event keys while hashing new WA identifiers.
    const legacyKey = `${normalizedChannel}:${String(eventId)}`;
    const eventKey = isWhatsApp ? `${normalizedChannel}:${EntityNormalizer.computeScopedHash('wa-event', eventId)}` : legacyKey;
    const claimed = await botRepo.claimEventOnce(eventKey, normalizedChannel, isWhatsApp ? legacyKey : null);
    if (!claimed) {
      return { handled: false, duplicate: true, actionType: null, replyText: null };
    }

    // UU PDP data minimization: hash sender immediately and never persist/log raw senderId
    const senderHash = BotAssistantService.computeSenderHash(normalizedChannel, senderId);
    const billingPeriod = ApiKeyService.getCurrentBillingPeriod(now);
    const siteUrl = resolvePublicSiteUrl();

    if (isUnsupportedMedia || (isWhatsApp && mediaType)) {
      await botRepo.recordUsage({
        channel: normalizedChannel,
        senderHash,
        actionType: 'HELP',
        billingPeriod,
      });
      return {
        handled: true,
        duplicate: false,
        actionType: 'HELP',
        replyText: isWhatsApp ? WhatsAppReply.mediaReply(mediaType, isApk) : formatUnsupportedMediaReply({ siteUrl }),
      };
    }

    const trimmed = String(text || '').trim();
    if (!trimmed || HELP_PATTERN.test(trimmed) || (isWhatsApp && trimmed === 'Halo SELIDIKI, saya mau cek pesan/rekening mencurigakan')) {
      await botRepo.recordUsage({
        channel: normalizedChannel,
        senderHash,
        actionType: 'HELP',
        billingPeriod,
      });
      return {
        handled: true,
        duplicate: false,
        actionType: 'HELP',
        replyText: isWhatsApp ? WhatsAppReply.help : formatHelpReply({ siteUrl }),
      };
    }

    // Per-channel monthly quota check (protects Meta free tier & compute)
    const limit = getChannelMonthlyLimit(normalizedChannel);
    const used = await botRepo.countPeriodUsage(normalizedChannel, senderHash, billingPeriod);
    if (used >= limit) {
      await botRepo.recordUsage({
        channel: normalizedChannel,
        senderHash,
        actionType: 'QUOTA_BLOCKED',
        billingPeriod,
      });
      return {
        handled: true,
        duplicate: false,
        actionType: 'QUOTA_BLOCKED',
        replyText: formatQuotaBlockedReply({
          channel: normalizedChannel,
          limit,
          used,
          billingPeriod,
          siteUrl,
        }),
      };
    }

    // Lightweight daily quota guard (SQLite-backed, hashed sender only)
    const dailyQuota = await QuotaGuardService.consumeDailyQuota({
      scope: `bot_${normalizedChannel.toLowerCase()}`,
      actorId: senderHash,
      now,
    });
    if (!dailyQuota.allowed) {
      await botRepo.recordUsage({
        channel: normalizedChannel,
        senderHash,
        actionType: 'QUOTA_BLOCKED',
        billingPeriod,
      });
      return {
        handled: true,
        duplicate: false,
        actionType: 'QUOTA_BLOCKED',
        replyText: formatQuotaBlockedReply({
          channel: normalizedChannel,
          limit: dailyQuota.limit,
          used: dailyQuota.limit,
          billingPeriod: dailyQuota.dayUtc,
          windowType: 'daily',
          siteUrl,
        }),
      };
    }

    const actorId = `bot:${normalizedChannel}:${senderHash}`;
    if (isWhatsApp) {
      const query = trimmed.slice(0, MAX_SCAN_TEXT_LENGTH);
      const reporting = /^lapor(?:\s|$)/i.test(query);
      const actionType = reporting ? 'REPORT' : classifyDirectQuery(query) ? 'ENTITY_CHECK' : 'SCAM_ANALYZE';
      const replyText = reporting ? await WhatsAppReply.report(query, senderHash) : await WhatsAppReply.lookup(query, actorId);
      await botRepo.recordUsage({ channel: normalizedChannel, senderHash, actionType, billingPeriod });
      return { handled: true, duplicate: false, actionType, replyText };
    }
    const directQuery = classifyDirectQuery(trimmed);

    // Case A & Case B: Direct bank/e-wallet or direct phone check
    if (directQuery) {
      const checkResult = await EntityCheckService.checkEntity({
        type: directQuery.type,
        value: directQuery.value,
        bankCode: directQuery.bankCode,
        actorId,
      });

      await botRepo.recordUsage({
        channel: normalizedChannel,
        senderHash,
        actionType: 'ENTITY_CHECK',
        billingPeriod,
      });

      const nextUsed = used + 1;
      const quotaInfo = {
        used: nextUsed,
        limit,
        remaining: Math.max(0, limit - nextUsed),
      };

      return {
        handled: true,
        duplicate: false,
        actionType: 'ENTITY_CHECK',
        replyText: formatEntityReply({
          checkResult,
          channel: normalizedChannel,
          quotaInfo,
          siteUrl,
        }),
      };
    }

    // Case C: Forwarded or free-form chat message -> scan + auto-check up to 2 embedded entities
    const boundedText = trimmed.slice(0, MAX_SCAN_TEXT_LENGTH);
    const analysis = await ScamAnalyzerService.analyzeMessage({
      text: boundedText,
      source: normalizedChannel.toLowerCase(),
    });

    const extracted = ScamAnalyzerService.extractNormalizedEntities(boundedText).slice(0, 2);
    const entityChecks = [];
    for (const candidate of extracted) {
      try {
        const result = await EntityCheckService.checkEntity({
          type: candidate.type,
          value: candidate.type === 'BANK_ACCOUNT' ? candidate.accountNumber : candidate.canonical,
          bankCode: candidate.bankCode,
          actorId,
        });
        entityChecks.push(result);
      } catch {
        // Gracefully ignore malformed extracted entity
      }
    }

    await botRepo.recordUsage({
      channel: normalizedChannel,
      senderHash,
      actionType: 'SCAM_ANALYZE',
      billingPeriod,
    });

    const nextUsed = used + 1;
    const quotaInfo = {
      used: nextUsed,
      limit,
      remaining: Math.max(0, limit - nextUsed),
    };

    return {
      handled: true,
      duplicate: false,
      actionType: 'SCAM_ANALYZE',
      replyText: formatChatAnalysisReply({
        analysis,
        entityChecks,
        channel: normalizedChannel,
        quotaInfo,
        siteUrl,
      }),
    };
  }
}

module.exports = BotAssistantService;
