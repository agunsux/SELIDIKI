'use strict';

const { mkdtemp, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createHash } = require('node:crypto');
const { createKnexInstance } = require('../db/knex');
const { setDatabase, checkSqliteWal } = require('../repositories');
const { prepareStartupDb } = require('../startupDb');

let directory;
let filename;
let db;
let queries;

async function connect() {
  if (db) await db.destroy();
  db = createKnexInstance(filename);
  setDatabase(db);
  queries = [];
  db.on('query', query => queries.push(query.sql));
}

const digest = async () => createHash('sha256').update(await readFile(filename)).digest('hex');
const writeQueries = () => queries.filter(sql => !/^\s*(?:select\b|pragma\s+(?:table_info\b|journal_mode\s*$|foreign_keys\s*=|busy_timeout\s*=))/i.test(sql));

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'selidiki-startup-'));
  filename = join(directory, 'startup test.sqlite');
  await connect();
});

afterEach(async () => {
  setDatabase();
  if (db) await db.destroy();
  db = undefined;
  await rm(directory, { recursive: true, force: true });
});

test('fresh bootstrap creates schema, snapshot and primary admin; second startup issues no write-class SQL', async () => {
  await prepareStartupDb({ skipBootstrap: false });
  expect(writeQueries().some(sql => /^create table/i.test(sql))).toBe(true);
  expect(writeQueries().some(sql => /^insert into [`"]verified_entities/i.test(sql))).toBe(true);
  const snapshot = await db('verified_entities').orderBy('id');
  expect(snapshot.length).toBeGreaterThan(0);
  expect(await db('users').where('email', 'admin@selidiki.id').first('role', 'status')).toEqual({ role: 'admin', status: 'active' });
  await connect();
  const before = await digest();
  await db.raw('PRAGMA query_only = ON');
  queries.length = 0;
  await prepareStartupDb({ skipBootstrap: false });
  expect(await checkSqliteWal()).toBe(true);
  expect(writeQueries()).toEqual([]);
  expect(await db('verified_entities').orderBy('id')).toEqual(snapshot);
  expect(await digest()).toBe(before);
});

test.each(['true', '1'])('skip=%s boots against an initialized WAL database without fixing stale snapshot or admin', async flag => {
  await prepareStartupDb({ skipBootstrap: false });
  const row = await db('verified_entities').orderBy('id').first('id');
  await db('verified_entities').where(row).update({ verified_as_of: '2000-01-01' });
  await db('users').where('email', 'admin@selidiki.id').update({ status: 'suspended' });
  await connect();
  const before = await digest();
  await db.raw('PRAGMA query_only = ON');
  queries.length = 0;
  const previous = process.env.SKIP_STARTUP_DB_BOOTSTRAP;
  process.env.SKIP_STARTUP_DB_BOOTSTRAP = flag;
  try {
    await expect(prepareStartupDb()).resolves.toMatch(/^skipped/);
    expect(await checkSqliteWal()).toBe(true);
  } finally {
    if (previous === undefined) delete process.env.SKIP_STARTUP_DB_BOOTSTRAP;
    else process.env.SKIP_STARTUP_DB_BOOTSTRAP = previous;
  }
  expect(writeQueries()).toEqual([]);
  expect(await digest()).toBe(before);
  expect((await db('verified_entities').where(row).first()).verified_as_of).toBe('2000-01-01');
  expect((await db('users').where('email', 'admin@selidiki.id').first()).status).toBe('suspended');
  await connect();
  await prepareStartupDb({ skipBootstrap: false });
  expect((await db('verified_entities').where(row).first()).verified_as_of).not.toBe('2000-01-01');
  expect((await db('users').where('email', 'admin@selidiki.id').first()).status).toBe('active');
});

test('skip refuses an incomplete schema without running DDL', async () => {
  await expect(prepareStartupDb({ skipBootstrap: true })).rejects.toThrow(/missing table phone_nodes/);
  expect(writeQueries()).toEqual([]);
});