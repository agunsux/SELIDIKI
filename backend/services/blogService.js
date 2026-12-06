const { blogRepo } = require('../repositories');

const statuses = new Set(['draft', 'scheduled', 'published', 'archived']);
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const invalid = (field) => Object.assign(new Error(`Periksa kolom ${field}.`), { status: 400 });
const utc = () => new Date().toISOString();
const words = (text) => text.replace(/\]\([^)]*\)/g, ']').match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length || 0;

function text(value, max, field) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw invalid(field);
  return value.trim();
}

function timestamp(value, field) {
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
    || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) throw invalid(field);
  return value;
}

function decode(row) {
  if (!row) return null;
  const { do_items_json, dont_items_json, faq_json, ...rest } = row;
  return { ...rest, do_items: JSON.parse(do_items_json), dont_items: JSON.parse(dont_items_json), faq: JSON.parse(faq_json) };
}

function normalize(input, old, now) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid('artikel');
  const data = { ...(old ? decode(old) : { status: 'draft', scheduled_at: null, author_name: 'Tim Edukasi SELIDIKI' }), ...input };
  const row = {};
  for (const [name, max] of Object.entries({ slug: 130, title: 220, excerpt: 550, content_markdown: 30000,
    category: 70, audience_tag: 100, target_keyword: 160, seo_title: 140, seo_description: 300, author_name: 100 })) {
    row[name] = text(data[name], max, name);
  }
  for (const field of ['slug', 'category']) if (!slugPattern.test(row[field])) throw invalid(field);
  for (const field of ['do_items', 'dont_items', 'faq']) {
    const list = data[field];
    if (!Array.isArray(list) || list.length > 12) throw invalid(field);
    row[`${field}_json`] = JSON.stringify(list.map((item) => field === 'faq' ? {
      question: text(item?.question, 250, field), answer: text(item?.answer, 900, field),
    } : text(item, 500, field)));
  }
  if (!statuses.has(data.status)) throw invalid('status');
  row.status = data.status;
  row.scheduled_at = timestamp(data.scheduled_at, 'scheduled_at');
  if (row.status === 'scheduled' && !row.scheduled_at) throw invalid('scheduled_at');
  row.published_at = row.status === 'published' ? old?.published_at || now : null;
  row.reading_time_minutes = Math.max(1, Math.ceil(words(row.content_markdown) / 180));
  return row;
}

function pagination(query, admin = false) {
  const result = { limit: admin ? 50 : 18, offset: 0 };
  for (const key of ['limit', 'offset']) {
    if (query[key] === undefined) continue;
    if (typeof query[key] !== 'string' || !/^\d{1,6}$/.test(query[key])) throw invalid(key);
    result[key] = Number(query[key]);
  }
  if (result.limit < 1 || result.limit > 100) throw invalid('limit');
  for (const key of ['category', 'q', ...(admin ? ['status'] : [])]) {
    if (query[key]) result[key] = text(query[key], 160, key);
  }
  if (result.status && !statuses.has(result.status)) throw invalid('status');
  return result;
}

const createBlogService = (repo = blogRepo, clock = utc, onLazyError = console.warn) => {
  let lastLazy = -Infinity;
  function publishDueScheduledPosts(actor) { return repo.publishDue(clock(), actor); }
  async function publicNow() {
    const now = clock();
    const ms = Date.parse(now);
    if (ms - lastLazy >= 60000) {
      lastLazy = ms;
      try { await publishDueScheduledPosts('lazy_request'); }
      catch (error) { onLazyError('Blog lazy publish failed:', error.code || 'unknown'); }
    }
    return clock();
  }
  async function save(id, input, action) {
    const now = clock();
    return decode(await repo.write(id, (old) => {
      if (action === 'publish' && old.status === 'published') return {};
      const fields = action === 'publish' ? { status: 'published' } : action === 'unpublish'
        ? { status: input?.status ?? 'draft', ...(input?.scheduled_at !== undefined ? { scheduled_at: input.scheduled_at } : {}) }
        : input;
      if (action === 'unpublish' && !['draft', 'scheduled'].includes(fields.status)) throw invalid('status');
      const values = normalize(fields, old, now);
      if (action === 'unpublish' && values.status === 'scheduled' && values.scheduled_at <= now) throw invalid('scheduled_at');
      const actions = [];
      if (values.status === 'published' && old?.status !== 'published') actions.push('manual_publish');
      if (old?.status === 'published' && values.status !== 'published') actions.push('unpublish');
      if (values.status === 'scheduled' && (old?.status !== 'scheduled' || old.scheduled_at !== values.scheduled_at)) actions.push('reschedule');
      return { values, actions };
    }, now));
  }
  return {
    publishDueScheduledPosts,
    listPublic: async (query) => repo.listPublic(pagination(query), await publicNow()),
    detailPublic: async (slug) => (slug.length <= 130 && slugPattern.test(slug)) ? decode(await repo.detailPublic(slug, await publicNow())) : null,
    sitemap: async () => ({ posts: await repo.sitemap(await publicNow()) }),
    listAdmin: (query) => repo.listAdmin(pagination(query, true)),
    get: async (id) => decode(await repo.get(id)),
    save, remove: (id) => repo.remove(id), logs: () => repo.logs(),
    seed: (posts, force = false) => {
      const now = clock();
      return repo.seed(posts.map((input) => {
        const row = normalize(input, null, now);
        if (words(row.content_markdown) < 800 || words(row.content_markdown) > 1100
          || input.do_items.length < 4 || input.dont_items.length < 4 || ![3, 4].includes(input.faq.length)) throw invalid(row.slug);
        if (row.status === 'published') row.published_at = timestamp(input.published_at, 'published_at');
        const stamp = row.published_at && row.published_at < now ? row.published_at : now;
        return { ...row, created_at: stamp, updated_at: stamp };
      }), force);
    },
  };
};

module.exports = { ...createBlogService(), createBlogService, words };