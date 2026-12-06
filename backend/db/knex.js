// db/knex.js
const knex = require('knex');
const fs = require('node:fs');
const path = require('path');

function configureSqlitePragmas(conn, done) {
  conn.run('PRAGMA journal_mode = WAL;', (walErr) => {
    if (walErr) return done(walErr);
    conn.run('PRAGMA synchronous = NORMAL;', (syncErr) => {
      if (syncErr) return done(syncErr);
      conn.run('PRAGMA foreign_keys = ON;', (fkErr) => {
        if (fkErr) return done(fkErr);
        conn.run('PRAGMA busy_timeout = 5000;', done);
      });
    });
  });
}

function createKnexInstance(filename) {
  const configuredPath =
    filename ||
    process.env.SQLITE_PATH ||
    process.env.SQLITE_DB_PATH ||
    path.resolve(__dirname, '../data/db.sqlite');
  const dbPath = configuredPath === ':memory:' ? configuredPath : path.resolve(configuredPath);
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  return knex({
    client: 'sqlite3',
    connection: {
      filename: dbPath,
    },
    useNullAsDefault: true,
    pool: {
      // SQLite supports a single concurrent writer; serializing through 1 pooled connection
      // combined with WAL + busy_timeout prevents SQLITE_BUSY lock-upgrade deadlocks and lost updates.
      min: 1,
      max: 1,
      afterCreate: (conn, done) => configureSqlitePragmas(conn, done),
    },
  });
}

const defaultKnex = createKnexInstance();
defaultKnex.createKnexInstance = createKnexInstance;
defaultKnex.configureSqlitePragmas = configureSqlitePragmas;

module.exports = defaultKnex;
