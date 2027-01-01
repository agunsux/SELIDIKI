const Assistant = require('./botAssistantService');
const Transport = require('./botTransportService');
const logger = require('../utils/logger');

const capacity = 32;
const windowSeconds = 24 * 60 * 60;
const queue = [];
let running = null;
let closing = false;

function parse(payload, phoneId) {
  if (payload?.object !== 'whatsapp_business_account' || !Array.isArray(payload.entry)) return [];
  const jobs = [];
  const now = Math.floor(Date.now() / 1000);
  for (const entry of payload.entry) {
    for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      const value = change?.value;
      if (change.field !== 'messages' || value?.metadata?.phone_number_id !== phoneId || !Array.isArray(value.messages)) continue;
      for (const msg of value.messages) {
        if (typeof msg?.from !== 'string' || !/^\d{8,15}$/.test(msg.from) || typeof msg.id !== 'string' || !msg.id || msg.id.length > 512) continue;
        const timestamp = Number(msg.timestamp);
        if (!Number.isSafeInteger(timestamp) || timestamp <= now - windowSeconds || timestamp > now + 300) continue;
        if (!['text', 'image', 'audio', 'voice', 'document', 'video', 'sticker'].includes(msg.type)) continue;
        const text = typeof msg.text?.body === 'string' ? msg.text.body.slice(0, 10000) : '';
        const isApk = msg.type === 'document' && (/\.apk$/i.test(String(msg.document?.filename || '').trim()) || msg.document?.mime_type === 'application/vnd.android.package-archive');
        jobs.push({ channel: 'WHATSAPP', senderId: msg.from, eventId: msg.id, timestamp, text, mediaType: msg.type === 'text' ? null : msg.type, isApk });
        if (jobs.length > capacity) return jobs;
      }
    }
  }
  return jobs;
}

function enqueue(jobs) {
  if (closing || jobs.length + queue.length + Number(Boolean(running)) > capacity) return false;
  queue.push(...jobs);
  if (!running) {
    running = new Promise((resolve) => setImmediate(resolve)).then(async () => {
      while (queue.length) {
        const job = queue.shift();
        try {
          const fresh = () => job.timestamp > Math.floor(Date.now() / 1000) - windowSeconds;
          if (!fresh()) continue;
          const result = await Assistant.handleIncoming(job);
          if (result.actionType === 'QUOTA_HARD_CAP_REACHED') {
            logger.warn('quota_hard_cap_reached', { channel: 'WHATSAPP' });
            continue;
          }
          if (result.replyText && fresh()) {
            const reserved = await Assistant.reserveWhatsAppSend(job.senderId);
            if (!reserved) {
              logger.warn('quota_hard_cap_reached', { channel: 'WHATSAPP' });
              continue;
            }
            if (fresh()) await Transport.sendWhatsAppText(job.senderId, result.replyText);
          }
        } catch {
          // Never emit an exception message/stack: it may contain user data.
          logger.warn('whatsapp_inbound_processing_failed');
        }
      }
    }).finally(() => { running = null; });
  }
  return true;
}

function drain() { return running || Promise.resolve(); }
function shutdown() { closing = true; return drain(); }

module.exports = { parse, enqueue, drain, shutdown };