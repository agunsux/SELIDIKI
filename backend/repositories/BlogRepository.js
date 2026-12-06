const { getDb } = require('./sqliteDb');

const cards = ['id', 'slug', 'title', 'excerpt', 'category', 'audience_tag', 'reading_time_minutes', 'author_name', 'updated_at'];
const publicDate = `CASE WHEN status = 'scheduled' THEN scheduled_at ELSE published_at END`;
const post = (db, id) => db('blog_posts').where({ id });
const next = (db) => db('blog_posts').where({ status: 'scheduled' }).orderBy('scheduled_at').orderBy('id');
const log = (db, row, action, actor, now) => db('blog_publish_logs').insert({
  post_id: row.id, slug: row.slug, action, actor, created_at: now,
});

function filters(query, { category, q, status }) {
  if (category) query.where({ category });
  if (status) query.where({ status });
  if (q) query.where((inner) => inner.whereRaw('instr(lower(title), lower(?)) > 0', [q])
    .orWhereRaw('instr(lower(excerpt), lower(?)) > 0', [q])
    .orWhereRaw('instr(lower(target_keyword), lower(?)) > 0', [q]));
  return query;
}

function visible(db, now) {
  return db('blog_posts').where((query) => query.where({ status: 'published' })
    .orWhere((due) => due.where({ status: 'scheduled' }).where('scheduled_at', '<=', now)));
}

async function publishDue(now, actor) {
  const db = getDb();
  return db.transaction(async (trx) => {
    // UPDATE as the first statement takes the write lock before reading any candidates.
    const rows = await trx('blog_posts').where({ status: 'scheduled' }).where('scheduled_at', '<=', now)
      .update({ status: 'published', published_at: trx.ref('scheduled_at'), updated_at: now }, ['id', 'slug', 'published_at']);
    if (rows.length) {
      for (const row of rows) await log(trx, row, 'auto_publish', actor, now);
    }
    const upcoming = await next(trx).first('scheduled_at');
    rows.sort((a, b) => a.published_at.localeCompare(b.published_at) || a.id - b.id);
    return { publishedCount: rows.length, publishedSlugs: rows.map((row) => row.slug), nextScheduledAt: upcoming?.scheduled_at ?? null };
  });
}

async function listPublic(params, now) {
  const db = getDb();
  const rows = await filters(visible(db, now), params).select(...cards, db.raw(`${publicDate} AS published_at`))
    .orderBy('published_at', 'desc').orderBy('id', 'desc').limit(params.limit + 1).offset(params.offset);
  return { posts: rows.slice(0, params.limit), hasMore: rows.length > params.limit };
}

async function detailPublic(slug, now) {
  const row = await visible(getDb(), now).where({ slug }).first();
  if (!row) return null;
  const { status, scheduled_at, created_at: _created, ...publicFields } = row;
  return { ...publicFields, published_at: status === 'scheduled' ? scheduled_at : row.published_at };
}

function sitemap(now) {
  const db = getDb();
  return visible(db, now).select('slug', 'updated_at', db.raw(`${publicDate} AS published_at`)).orderBy('id');
}

async function listAdmin(params) {
  const db = getDb();
  return db.transaction(async (trx) => {
    const counts = { total: 0, published: 0, scheduled: 0, draft: 0, archived: 0 };
    for (const { status, count } of await trx('blog_posts').groupBy('status').select('status').count({ count: '*' })) {
      counts[status] = Number(count);
      counts.total += Number(count);
    }
    const nextScheduled = await next(trx).first('id', 'title', 'scheduled_at') || null;
    const rows = await filters(trx('blog_posts'), params).select(...cards, 'status', 'target_keyword', 'scheduled_at', 'published_at')
      .orderByRaw("COALESCE(scheduled_at, published_at, created_at), id").limit(params.limit + 1).offset(params.offset);
    return { posts: rows.slice(0, params.limit), hasMore: rows.length > params.limit, counts, nextScheduled };
  });
}

async function write(id, mutate, now) {
  const db = getDb();
  return db.transaction(async (trx) => {
    // The no-op update reserves the writer before the read/merge, also across processes.
    if (id !== null) await post(trx, id).update({ id: trx.ref('id') });
    const old = id === null ? null : await post(trx, id).first();
    if (id !== null && !old) return null;
    const { values, actions } = mutate(old);
    if (!values) return old;
    const [row] = id === null
      ? await trx('blog_posts').insert({ ...values, created_at: now, updated_at: now }, '*')
      : await post(trx, id).update({ ...values, updated_at: now }, '*');
    for (const action of actions) await log(trx, row, action, 'admin', now);
    return row;
  });
}

async function seed(rows, force) {
  const db = getDb();
  return db.transaction(async (trx) => {
    let applied = 0;
    for (const row of rows) {
      const insert = trx('blog_posts').insert(row).onConflict('slug');
      const { created_at: _created, ...updates } = row;
      const changed = await (force ? insert.merge(updates) : insert.ignore()).returning('id');
      applied += changed.length;
    }
    return { applied, skipped: rows.length - applied };
  });
}

module.exports = {
  listPublic, detailPublic, sitemap, publishDue, listAdmin, write, seed,
  get: (id) => post(getDb(), id).first(),
  remove: (id) => post(getDb(), id).del(),
  logs: () => getDb()('blog_publish_logs').orderBy('id', 'desc').limit(30),
};