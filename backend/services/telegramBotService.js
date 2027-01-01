// services/telegramBotService.js
/**
 * TelegramBotService — Rp 0 Unlimited Per-Message Chat Channel
 *
 * Reuses UniversalSearchService (+ UrlShieldService + SocialEngineeringService)
 * and existing BotAssistantService idempotency & UU PDP hashed-sender tracking.
 * Gracefully skips outbound calls when TELEGRAM_BOT_TOKEN is unset.
 */
const { botRepo } = require('../repositories');
const UniversalSearchService = require('./universalSearchService');
const SocialEngineeringService = require('./socialEngineeringService');
const ApiKeyService = require('./apiKeyService');
const QuotaGuardService = require('./quotaGuardService');
const EntityNormalizer = require('../utils/entityNormalizer');
const {
  resolvePublicSiteUrl,
  formatHelpReply,
  formatUnsupportedMediaReply,
  formatQuotaBlockedReply,
} = require('../utils/botReplyFormatter');

const MAX_SCAN_TEXT_LENGTH = 10000;
const HELP_PATTERN = /^(?:\/(?:start|help)(?:@[a-zA-Z0-9_]+)?|help|menu|halo|bantuan|hai|hello|hi)[!.?\s]*$/i;
const CEK_PREFIX_PATTERN = /^\/cek(?:@[a-zA-Z0-9_]+)?(?:\s+([\s\S]+))?$/i;
const MAX_TELEGRAM_REPLY_LENGTH = 1600;

function clamp(text) {
  const clean = String(text || '').trim();
  if (clean.length <= MAX_TELEGRAM_REPLY_LENGTH) return clean;
  return `${clean.slice(0, MAX_TELEGRAM_REPLY_LENGTH - 3).trimEnd()}...`;
}

function formatTelegramHelp(siteUrl) {
  return clamp([
    formatHelpReply({ siteUrl }),
    '',
    'Perintah cepat:',
    '• /cek <link / no. HP / bank rekening / teks chat>',
    '• Atau langsung forward pesan mencurigakan ke bot ini (Rp 0 tanpa kuota 1.000 pesan).',
  ].join('\n'));
}

function formatTelegramResultCard(result, siteUrl) {
  const score = Number(result?.risk?.score || 0);
  const label = String(result?.risk?.label || 'BELUM_ADA_LAPORAN');
  const header = label === 'RISIKO_TINGGI'
    ? '🔴 RISIKO TINGGI'
    : score > 0 || (result?.signals || []).length > 0
      ? '🟡 PERLU WASPADA'
      : '⚪ BELUM ADA LAPORAN TERCATAT';

  const lines = [
    `SELIDIKI Telegram (Rp 0) — ${header}`,
    `Skor Risiko: ${score}/100 | Status: ${label} | Tipe: ${result?.detectedType || 'MESSAGE'}`,
  ];

  if (result?.entity?.maskedDisplay) {
    lines.push(`Entitas: ${result.entity.maskedDisplay}`);
  }
  if (result?.sourceAttribution?.length) {
    const sources = result.sourceAttribution.map((s) => s.label).filter(Boolean).slice(0, 3);
    if (sources.length) lines.push(`Sumber: ${sources.join(', ')}`);
  }

  const tactics = Array.isArray(result?.tactics) && result.tactics.length
    ? result.tactics
    : SocialEngineeringService.analyze({
        text: '',
        signals: result?.signals || [],
        riskScore: score,
      }).tactics;

  if (tactics.length > 0) {
    lines.push('Taktik terdeteksi:');
    for (const t of tactics.slice(0, 3)) {
      lines.push(`- ${t.label}`);
    }
  } else if (Array.isArray(result?.signals) && result.signals.length > 0) {
    lines.push('Indikator terdeteksi:');
    for (const s of result.signals.slice(0, 3)) {
      lines.push(`- ${s.explanation || s.code}`);
    }
  } else if (score === 0) {
    lines.push('Belum ada laporan tercatat — tetap waspada.');
  }

  if (result?.urlShield?.finalDomain && result.urlShield.isShortener) {
    lines.push(`Domain tujuan akhir: ${result.urlShield.finalDomain}`);
  }
  if (typeof result?.urlShield?.domainAgeDays === 'number') {
    lines.push(`Umur domain (RDAP): ${result.urlShield.domainAgeDays} hari`);
  }

  const extracted = Array.isArray(result?.extractedEntities) ? result.extractedEntities : [];
  if (extracted.length > 0) {
    lines.push('Entitas terkait dalam pesan:');
    for (const e of extracted.slice(0, 2)) {
      lines.push(`- ${e.maskedDisplay} (skor ${e.knownRiskScore || 0}/100)`);
    }
  }

  const nextSteps = Array.isArray(result?.nextSteps) ? result.nextSteps : [];
  if (nextSteps.length > 0) {
    lines.push(`Saran: ${nextSteps[0]}`);
  }

  lines.push('');
  lines.push(`Cek pra-transfer: ${siteUrl}/check`);
  lines.push(`Lapor: ${siteUrl}/lapor | Sanggah: ${siteUrl}/sanggah`);
  lines.push('Catatan: Indikator risiko berbasis laporan & pola, bukan vonis hukum.');

  return clamp(lines.join('\n'));
}

class TelegramBotService {
  static isConfigured(env = process.env) {
    return Boolean((env.TELEGRAM_BOT_TOKEN || '').trim());
  }

  static getPublicUsername(env = process.env) {
    const raw = String(env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME || '').replace(/^@/, '').trim();
    return /^[a-zA-Z0-9_]{5,32}$/.test(raw) ? raw : null;
  }

  static async handleIncoming({
    senderId,
    eventId,
    text = '',
    isUnsupportedMedia = false,
    now = new Date(),
  }) {
    const eventKey = `TELEGRAM:${String(eventId)}`;
    const claimed = await botRepo.claimEventOnce(eventKey, 'TELEGRAM');
    if (!claimed) {
      return { handled: false, duplicate: true, actionType: null, replyText: null };
    }

    const senderHash = EntityNormalizer.computeScopedHash('TELEGRAM', String(senderId));
    const billingPeriod = ApiKeyService.getCurrentBillingPeriod(now);
    const siteUrl = resolvePublicSiteUrl();

    if (isUnsupportedMedia) {
      await botRepo.recordUsage({ channel: 'TELEGRAM', senderHash, actionType: 'HELP', billingPeriod });
      return {
        handled: true,
        duplicate: false,
        actionType: 'HELP',
        replyText: formatUnsupportedMediaReply({ siteUrl }),
      };
    }

    const trimmed = String(text || '').trim();
    if (!trimmed || HELP_PATTERN.test(trimmed)) {
      await botRepo.recordUsage({ channel: 'TELEGRAM', senderHash, actionType: 'HELP', billingPeriod });
      return {
        handled: true,
        duplicate: false,
        actionType: 'HELP',
        replyText: formatTelegramHelp(siteUrl),
      };
    }

    let query = trimmed;
    const cekMatch = trimmed.match(CEK_PREFIX_PATTERN);
    if (cekMatch) {
      query = String(cekMatch[1] || '').trim();
      if (!query) {
        await botRepo.recordUsage({ channel: 'TELEGRAM', senderHash, actionType: 'HELP', billingPeriod });
        return {
          handled: true,
          duplicate: false,
          actionType: 'HELP',
          replyText: 'Format: /cek <link / nomor HP / BCA 1234567890 / teks chat mencurigakan>',
        };
      }
    }

    const dailyQuota = await QuotaGuardService.consumeDailyQuota({
      scope: 'bot_telegram',
      actorId: senderHash,
      now,
    });
    if (!dailyQuota.allowed) {
      await botRepo.recordUsage({ channel: 'TELEGRAM', senderHash, actionType: 'QUOTA_BLOCKED', billingPeriod });
      return {
        handled: true,
        duplicate: false,
        actionType: 'QUOTA_BLOCKED',
        replyText: formatQuotaBlockedReply({
          channel: 'TELEGRAM',
          limit: dailyQuota.limit,
          used: dailyQuota.limit,
          billingPeriod: dailyQuota.dayUtc,
          windowType: 'daily',
          siteUrl,
        }),
      };
    }

    const boundedQuery = query.slice(0, MAX_SCAN_TEXT_LENGTH);
    const result = await UniversalSearchService.search({
      query: boundedQuery,
      actorId: `bot:TELEGRAM:${senderHash}`,
      localOnly: true,
    });

    const actionType = ['PHONE', 'BANK_ACCOUNT', 'URL_DOMAIN', 'ILLEGAL_ENTITY'].includes(result.detectedType)
      ? 'ENTITY_CHECK'
      : 'SCAM_ANALYZE';

    await botRepo.recordUsage({
      channel: 'TELEGRAM',
      senderHash,
      actionType,
      billingPeriod,
    });

    return {
      handled: true,
      duplicate: false,
      actionType,
      replyText: formatTelegramResultCard(result, siteUrl),
      detectedType: result.detectedType,
      riskScore: result.risk?.score ?? 0,
    };
  }
}

module.exports = TelegramBotService;
