const ensureSqliteObject = require('./ensureSqliteObject');
async function ensureBlogSchema(db, options) {
  const ensureObject = sql => ensureSqliteObject(db, sql, options);
  await ensureObject(`CREATE TABLE IF NOT EXISTS blog_posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT UNIQUE NOT NULL, title TEXT NOT NULL, excerpt TEXT NOT NULL,
    content_markdown TEXT NOT NULL, category TEXT NOT NULL, audience_tag TEXT NOT NULL,
    target_keyword TEXT NOT NULL, seo_title TEXT NOT NULL, seo_description TEXT NOT NULL,
    do_items_json TEXT NOT NULL, dont_items_json TEXT NOT NULL, faq_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('draft','scheduled','published','archived')),
    scheduled_at TEXT, published_at TEXT,
    reading_time_minutes INTEGER NOT NULL DEFAULT 5,
    author_name TEXT NOT NULL DEFAULT 'Tim Edukasi SELIDIKI',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    CHECK (status <> 'scheduled' OR scheduled_at IS NOT NULL),
    CHECK (status <> 'published' OR published_at IS NOT NULL)
  )`);
  await ensureObject('CREATE INDEX IF NOT EXISTS blog_status_schedule ON blog_posts(status, scheduled_at)');
  await ensureObject('CREATE INDEX IF NOT EXISTS blog_category_status ON blog_posts(category, status)');
  // The UNIQUE constraint on slug already supplies its index. Logs survive post deletion.
  await ensureObject(`CREATE TABLE IF NOT EXISTS blog_publish_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER NOT NULL, slug TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('auto_publish','manual_publish','reschedule','unpublish')),
    actor TEXT NOT NULL, created_at TEXT NOT NULL
  )`);
}

module.exports = { ensureBlogSchema };