// db/knex.js
const knex = require('knex');
const fs = require('node:fs');
const path = require('path');
const { pathToFileURL } = require('node:url');

function configureSqlitePragmas(conn, done, requireExistingWal = false) {
  const finish = (walErr) => {
    if (walErr) return done(walErr);
    conn.run('PRAGMA synchronous = NORMAL;', (syncErr) => {
      if (syncErr) return done(syncErr);
      conn.run('PRAGMA foreign_keys = ON;', (fkErr) => {
        if (fkErr) return done(fkErr);
        conn.run('PRAGMA busy_timeout = 5000;', done);
      });
    });
  };
  conn.get('PRAGMA journal_mode;', (err, row) => {
    if (err || row?.journal_mode === 'wal') return finish(err);
    if (requireExistingWal) return finish(new Error('Startup SQLite requires an existing WAL database'));
    conn.run('PRAGMA journal_mode = WAL;', finish);
  });
}

function createKnexInstance(filename) {
  const configuredPath =
    filename ||
    process.env.SQLITE_PATH ||
    process.env.SQLITE_DB_PATH ||
    path.resolve(__dirname, '../data/db.sqlite');
  const dbPath = configuredPath === ':memory:' ? configuredPath : path.resolve(configuredPath);
  const skipBootstrap = /^(true|1)$/i.test(process.env.SKIP_STARTUP_DB_BOOTSTRAP || '') && !filename;
  if (skipBootstrap && dbPath === ':memory:') throw new Error('Startup SQLite skip mode requires a preinitialized file');
  if (!skipBootstrap && dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  return knex({
    client: 'sqlite3',
    connection: {
      // Knex includes OPEN_CREATE; SQLite's URI mode=rw prevents accidental file creation.
      filename: skipBootstrap ? `${pathToFileURL(dbPath).href}?mode=rw` : dbPath,
      ...(skipBootstrap ? { flags: ['OPEN_URI'] } : {}),
    },
    useNullAsDefault: true,
    pool: {
      // SQLite supports a single concurrent writer; serializing through 1 pooled connection
      // combined with WAL + busy_timeout prevents SQLITE_BUSY lock-upgrade deadlocks and lost updates.
      min: 1,
      max: 1,
      afterCreate: (conn, done) => configureSqlitePragmas(conn, done, skipBootstrap),
    },
  });
}

const defaultKnex = createKnexInstance();
defaultKnex.createKnexInstance = createKnexInstance;
defaultKnex.configureSqlitePragmas = configureSqlitePragmas;

module.exports = defaultKnex;
