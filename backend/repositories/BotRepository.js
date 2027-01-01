// repositories/BotRepository.js
/**
 * BotRepository — Webhook idempotency and UU PDP-minimized usage tracking
 * for Telegram & WhatsApp Cloud API bot channels.
 *
 * Strictly stores HMAC-SHA256 sender_hash only (never raw chat_id or phone number).
 */
const sqliteDb = require('./sqliteDb');

const BILLABLE_ACTIONS = ['ENTITY_CHECK', 'SCAM_ANALYZE'];

class BotRepository {
  /**
   * Atomically claim an event key once (INSERT OR IGNORE).
   * Returns true if this is the first time seeing eventKey, false on duplicate retry.
   *
   * @param {string} eventKey
   * @param {'TELEGRAM'|'WHATSAPP'} channel
   * @returns {Promise<boolean>}
   */
  async claimEventOnce(eventKey, channel, legacyKey = null) {
    const db = await sqliteDb.ensureReady();
    if (legacyKey && await db('bot_processed_events').where('event_key', legacyKey.slice(0, 128)).first('event_key')) return false;
    const now = new Date().toISOString();
    const inserted = await db('bot_processed_events')
      .insert({
        event_key: String(eventKey).slice(0, 128),
        channel: String(channel).toUpperCase(),
        created_at: now,
      })
      .onConflict('event_key')
      .ignore()
      .returning('event_key');

    return Array.isArray(inserted) && inserted.length > 0;
  }

  async getWhatsAppMonitor(day, month, { globalLimit = 950 } = {}) {
    const db = await sqliteDb.ensureReady();
    const safeLimit = Math.min(Math.max(Number.parseInt(String(globalLimit), 10) || 950, 1), 950);
    const softCapThreshold = Math.floor(safeLimit * 0.8);
    const cutoff = new Date(Date.now() - 32 * 86400000).toISOString();
    const events = db('bot_processed_events').where({ channel: 'WHATSAPP' });
    const usage = db('bot_usage_logs').where({ channel: 'WHATSAPP' }).whereIn('action_type', BILLABLE_ACTIONS);
    const [event, today, monthly, reports, reserved, hardCapHits, telegramMonth] = await Promise.all([
      events.count('* as total').max('created_at as last').first(),
      usage.clone().where('created_at', '>=', day).count('* as total').first(),
      usage.clone().where({ billing_period: month }).count('* as total').first(),
      db('fraud_reports').whereRaw("CASE WHEN json_valid(evidence) THEN json_extract(evidence, '$.source') END = ?", ['wa_bot_report']).count('* as total').first(),
      db('bot_usage_logs').where({ channel: 'WHATSAPP', action_type: 'SEND_RESERVED' }).where('created_at', '>=', cutoff).count('* as total').first(),
      db('bot_usage_logs').where({ channel: 'WHATSAPP', action_type: 'QUOTA_HARD_CAP_REACHED', billing_period: month }).count('* as total').first(),
      db('bot_usage_logs').where({ channel: 'TELEGRAM', billing_period: month }).whereIn('action_type', BILLABLE_ACTIONS).count('* as total').first(),
    ]);
    const globalUsedThisMonth = Number(reserved.total);
    return {
      events: Number(event.total),
      today: Number(today.total),
      month: Number(monthly.total),
      reports: Number(reports.total),
      lastMessageAt: event.last,
      globalMonthlyLimit: safeLimit,
      softCapThreshold,
      globalUsedThisMonth,
      softCapReached: globalUsedThisMonth >= softCapThreshold,
      hardCapReached: globalUsedThisMonth >= safeLimit,
      quotaHardCapEvents: Number(hardCapHits.total),
      telegramMonth: Number(telegramMonth.total),
    };
  }

  async countGlobalWhatsAppSends(now = new Date()) {
    const db = await sqliteDb.ensureReady();
    const cutoff = new Date(now.getTime() - 32 * 86400000).toISOString();
    const row = await db('bot_usage_logs')
      .where({ channel: 'WHATSAPP', action_type: 'SEND_RESERVED' })
      .where('created_at', '>=', cutoff)
      .count('* as total')
      .first();
    return Number(row?.total || 0);
  }

  async reserveWhatsAppSend({ senderHash, billingPeriod, now, hardCap = 950 }) {
    const db = await sqliteDb.ensureReady();
    const safeCap = Math.min(Math.max(Number.parseInt(String(hardCap), 10) || 950, 1), 950);
    // A single conditional write is atomic even across processes. Reserve before
    // sending and count failed/ambiguous requests too. 32 days spans any Meta month.
    const cutoff = new Date(now.getTime() - 32 * 86400000).toISOString();
    const rows = await db.raw(`INSERT INTO bot_usage_logs (channel, sender_hash, action_type, billing_period, created_at)
      SELECT 'WHATSAPP', ?, 'SEND_RESERVED', ?, ? WHERE (
        SELECT count(*) FROM bot_usage_logs WHERE channel = 'WHATSAPP' AND action_type = 'SEND_RESERVED'
        AND created_at >= ?
      ) < ? RETURNING id`, [senderHash, billingPeriod, now.toISOString(), cutoff, safeCap]);
    return rows.length > 0;
  }

  /**
   * Count billable bot checks (ENTITY_CHECK and SCAM_ANALYZE only; HELP is free)
   * for a hashed sender within a YYYY-MM billing period.
   *
   * @param {'TELEGRAM'|'WHATSAPP'} channel
   * @param {string} senderHash
   * @param {string} billingPeriod
   * @returns {Promise<number>}
   */
  async countPeriodUsage(channel, senderHash, billingPeriod) {
    const db = await sqliteDb.ensureReady();
    const row = await db('bot_usage_logs')
      .where({
        channel: String(channel).toUpperCase(),
        sender_hash: senderHash,
        billing_period: billingPeriod,
      })
      .whereIn('action_type', BILLABLE_ACTIONS)
      .count('* as cnt')
      .first();

    return Number(row?.cnt || 0);
  }

  /**
   * Record a bot action against a hashed sender.
   *
   * @param {{ channel: string, senderHash: string, actionType: string, billingPeriod: string }} params
   */
  async recordUsage({ channel, senderHash, actionType, billingPeriod }) {
    const db = await sqliteDb.ensureReady();
    const record = {
      channel: String(channel).toUpperCase(),
      sender_hash: senderHash,
      action_type: String(actionType).toUpperCase(),
      billing_period: billingPeriod,
      created_at: new Date().toISOString(),
    };
    const [id] = await db('bot_usage_logs').insert(record);
    return { id, ...record };
  }

  /**
   * Aggregate monthly bot usage statistics for Ops Metrics.
   *
   * @param {string} billingPeriod
   * @returns {Promise<{ totalThisMonth: number, telegramThisMonth: number, whatsappThisMonth: number, quotaBlockedThisMonth: number }>}
   */
  async getMonthlyBotStats(billingPeriod) {
    const db = await sqliteDb.ensureReady();
    const rows = await db('bot_usage_logs')
      .select('channel', 'action_type')
      .count('* as cnt')
      .where({ billing_period: billingPeriod })
      .groupBy('channel', 'action_type');

    let telegramThisMonth = 0;
    let whatsappThisMonth = 0;
    let quotaBlockedThisMonth = 0;

    for (const row of rows) {
      const count = Number(row.cnt || 0);
      const action = String(row.action_type || '').toUpperCase();
      const ch = String(row.channel || '').toUpperCase();
      if (action === 'QUOTA_BLOCKED') {
        quotaBlockedThisMonth += count;
      } else if (BILLABLE_ACTIONS.includes(action)) {
        if (ch === 'TELEGRAM') telegramThisMonth += count;
        else if (ch === 'WHATSAPP') whatsappThisMonth += count;
      }
    }

    return {
      totalThisMonth: telegramThisMonth + whatsappThisMonth,
      telegramThisMonth,
      whatsappThisMonth,
      quotaBlockedThisMonth,
    };
  }
}

module.exports = new BotRepository();
