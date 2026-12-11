'use strict';

const sqlite = require('./sqliteDb');
const { createHash } = require('node:crypto');

function checksum(rows, columns) {
  const ordered = [...rows].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return createHash('sha256').update(JSON.stringify(ordered.map(row => columns.map(column => row[column])))).digest('hex');
}

module.exports = {
  async seedSnapshot(rows) {
    if (!rows.length) throw new Error('Refusing to seed an empty regulatory snapshot');
    const db = await sqlite.ensureReady();
    // Compare all seed-managed fields, including regulator snapshot versions (verified_as_of).
    // Timestamps belong to the database and must not trigger a rewrite.
    const columns = Object.keys(rows[0]).filter(key => key !== 'created_at' && key !== 'updated_at').sort();
    const existing = await db('verified_entities').select(columns);
    if (existing.length === rows.length && checksum(existing, columns) === checksum(rows, columns)) return false;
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
    return true;
  },

  async list() {
    const db = await sqlite.ensureReady();
    return db('verified_entities').orderBy('normalized_name').orderBy('id');
  },
};