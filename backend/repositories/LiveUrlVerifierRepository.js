'use strict';

const sqlite = require('./sqliteDb');

const MAX_CACHE_ROWS = 5000;

module.exports = {
  async get(key, now) {
    const db = await sqlite.ensureReady();
    return db('live_url_verifier_cache').where({ cache_key: key }).where('expires_at', '>', now).first();
  },
  async put(key, flagged, now, ttl, payload = null) {
    const db = await sqlite.ensureReady();
    const payloadJson = payload === null || payload === undefined ? null : JSON.stringify(payload);
    await db.transaction(async (trx) => {
      await trx('live_url_verifier_cache').where('expires_at', '<=', now).del();
      await trx('live_url_verifier_cache')
        .insert({
          cache_key: key,
          flagged: Number(Boolean(flagged)),
          expires_at: now + ttl,
          payload_json: payloadJson,
        })
        .onConflict('cache_key')
        .merge({
          flagged: Number(Boolean(flagged)),
          expires_at: now + ttl,
          payload_json: payloadJson,
        });
      const countRow = await trx('live_url_verifier_cache').count('* as cnt').first();
      const total = Number(countRow?.cnt || 0);
      if (total > MAX_CACHE_ROWS) {
        const excess = total - MAX_CACHE_ROWS;
        const oldest = await trx('live_url_verifier_cache')
          .select('cache_key')
          .orderBy('expires_at', 'asc')
          .limit(excess);
        if (oldest.length > 0) {
          await trx('live_url_verifier_cache')
            .whereIn('cache_key', oldest.map((row) => row.cache_key))
            .del();
        }
      }
    });
  },
};