'use strict';

const sqlite = require('./sqliteDb');

module.exports = {
  async seedSnapshot(rows) {
    const db = await sqlite.ensureReady();
    await db.transaction(async (trx) => {
      // Only deploy a complete, validated snapshot. Remove withdrawn entries instead of
      // continuing to show stale licenses indefinitely after an upstream correction.
      const previous = await trx('verified_entities').select('id', 'created_at');
      const previousById = new Map(previous.map((entry) => [entry.id, entry.created_at]));
      const currentIds = new Set(rows.map((entry) => entry.id));
      for (const entry of previous) {
        if (!currentIds.has(entry.id)) await trx('verified_entities').where({ id: entry.id }).del();
      }
      for (let i = 0; i < rows.length; i += 40) {
        const batch = rows.slice(i, i + 40).map((row) => ({
          ...row, created_at: previousById.get(row.id) || row.created_at,
        }));
        await trx('verified_entities').insert(batch).onConflict('id').merge();
      }
    });
  },

  async list() {
    const db = await sqlite.ensureReady();
    return db('verified_entities').orderBy('normalized_name').orderBy('id');
  },
};