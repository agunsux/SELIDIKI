'use strict';

const sqlite = require('./sqliteDb');

module.exports = {
  async get(key, now) {
    const db = await sqlite.ensureReady();
    return db('live_url_verifier_cache').where({ cache_key: key }).where('expires_at', '>', now).first();
  },
  async put(key, flagged, now, ttl) {
    const db = await sqlite.ensureReady();
    await db.transaction(async (trx) => {
      await trx('live_url_verifier_cache').where('expires_at', '<=', now).del();
      await trx('live_url_verifier_cache').insert({ cache_key: key, flagged: Number(flagged), expires_at: now + ttl })
        .onConflict('cache_key').merge();
    });
  },
};