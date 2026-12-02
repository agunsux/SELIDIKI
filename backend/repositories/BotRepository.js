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
  async claimEventOnce(eventKey, channel) {
    const db = await sqliteDb.ensureReady();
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
