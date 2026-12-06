const express = require('express');
const request = require('supertest');
const knex = require('../db/knex');
const { blogRepo, ensureSchema, setDatabase } = require('../repositories');
const { createBlogService, words } = require('../services/blogService');
const { createBlogRoutes } = require('../routes/blogRoutes');
const seeds = require('../seeds/blog_caturwulan_1.json');

const key = 'synthetic-blog-test-credential';
const original = process.env.SELIDIKI_INTERNAL_API_KEY;
const initial = '2026-12-07T02:00:00.000Z';
const admin = '/api/v1/admin/blog';
const internal = '/api/v1/internal/blog/publish-due';
const publicPath = '/api/v1/blog';
let app, db, now, service;
const authorized = (req) => req.set('x-internal-api-key', key);

beforeEach(async () => {
  process.env.SELIDIKI_INTERNAL_API_KEY = key;
  db = knex.createKnexInstance(':memory:');
  setDatabase(db);
  await ensureSchema();
  now = initial;
  service = createBlogService(blogRepo, () => now);
  app = express();
  app.use(express.json());
  app.use('/api/v1', createBlogRoutes(service));
});

afterEach(async () => {
  setDatabase();
  await db.destroy();
  if (original === undefined) delete process.env.SELIDIKI_INTERNAL_API_KEY;
  else process.env.SELIDIKI_INTERNAL_API_KEY = original;
});

test('seeds exactly 18 complete Monday guides without overwriting an editorial change', async () => {
  expect(seeds).toHaveLength(18);
  expect(new Set(seeds.map(({ slug }) => slug)).size).toBe(18);
  seeds.forEach((seed, index) => {
    const stamp = new Date(Date.UTC(2026, 11, 7 + index * 7, 1)).toISOString();
    expect(index ? seed.scheduled_at : seed.published_at).toBe(stamp);
    expect(seed.status).toBe(index ? 'scheduled' : 'published');
    expect(words(seed.content_markdown)).toBeGreaterThanOrEqual(800);
    expect(words(seed.content_markdown)).toBeLessThanOrEqual(1100);
    expect(seed.content_markdown).toContain('## Kenapa Masih Banyak Orang yang Kena');
  });
  expect(await service.seed(seeds)).toEqual({ applied: 18, skipped: 0 });
  await authorized(request(app).put(`${admin}/1`)).send({ title: 'Judul redaksi' }).expect(200);
  expect(await service.seed(seeds)).toEqual({ applied: 0, skipped: 18 });
  const { body } = await authorized(request(app).get(admin)).expect(200);
  expect(body.counts).toEqual({ total: 18, published: 1, scheduled: 17, draft: 0, archived: 0 });
  expect(body.posts[0].title).toBe('Judul redaksi');
  expect(body.nextScheduled.scheduled_at).toBe(seeds[1].scheduled_at);
});

test('future, draft, and archived posts never appear in public list, detail, or sitemap', async () => {
  await service.seed(seeds);
  for (const status of ['draft', 'archived']) await service.save(null, { ...seeds[0], status, slug: `not-visible-${status}` });
  const { body } = await request(app).get(publicPath).expect(200).expect('Cache-Control', /s-maxage=60/);
  expect(body.posts.map((post) => post.slug)).toEqual([seeds[0].slug]);
  expect(body.posts[0]).not.toHaveProperty('content_markdown');
  const detail = await request(app).get(`${publicPath}/${seeds[0].slug}`).expect(200);
  expect(detail.body).not.toHaveProperty('scheduled_at');
  for (const slug of [seeds[1].slug, 'not-visible-draft', 'not-visible-archived']) {
    await request(app).get(`${publicPath}/${slug}`).expect(404).expect('Cache-Control', /no-store/);
  }
  const sitemap = await request(app).get('/api/v1/blog-sitemap').expect(200);
  expect(sitemap.body.posts.map(({ slug }) => slug)).toEqual([seeds[0].slug]);
});

test('due content appears at the exact time even while persistence is throttled', async () => {
  await service.seed(seeds);
  now = '2026-12-14T00:59:59.000Z';
  await request(app).get(`${publicPath}/${seeds[1].slug}`).expect(404);
  now = seeds[1].scheduled_at;
  const result = await request(app).get(`${publicPath}/${seeds[1].slug}`).expect(200);
  expect(result.body.published_at).toBe(now);
  expect((await service.get(2)).status).toBe('scheduled');
  expect((await request(app).get('/api/v1/blog-sitemap')).body.posts).toHaveLength(2);
  now = '2026-12-14T01:01:00.000Z';
  await request(app).get(publicPath).expect(200);
  expect((await service.get(2)).status).toBe('published');
  expect(await service.logs()).toEqual([expect.objectContaining({ actor: 'lazy_request', action: 'auto_publish' })]);
});

test('concurrent workflow requests persist one atomic publication per due row', async () => {
  await service.seed(seeds);
  now = seeds[2].scheduled_at;
  await request(app).post(internal).expect(401);
  const responses = await Promise.all(Array.from({ length: 3 }, () => authorized(request(app).post(internal)).expect(200)));
  expect(responses.flatMap(({ body }) => body.publishedSlugs)).toEqual([seeds[1].slug, seeds[2].slug]);
  expect(responses.every(({ body }) => body.nextScheduledAt === seeds[3].scheduled_at)).toBe(true);
  const logs = await service.logs();
  expect(logs).toHaveLength(2);
  expect(logs.every(({ actor, action }) => actor === 'github_actions' && action === 'auto_publish')).toBe(true);
  expect((await service.get(3)).published_at).toBe(seeds[2].scheduled_at);
  expect((await service.get(4)).status).toBe('scheduled');
});

test('admin key is mandatory; create, update schedule, publish, unpublish and delete remain isolated', async () => {
  await request(app).get(admin).expect(401);
  await request(app).get(`${admin}/logs`).set('x-internal-api-key', 'wrong').expect(403);
  const input = { ...seeds[0], slug: 'contoh-uji-editor', status: 'draft' };
  const created = await authorized(request(app).post(admin)).send(input).expect(201);
  const path = `${admin}/${created.body.id}`;
  await authorized(request(app).post(admin)).send(input).expect(409);
  await authorized(request(app).put(path)).send({ status: 'scheduled', scheduled_at: '2026-02-30T01:00:00.000Z' }).expect(400);
  await authorized(request(app).put(path)).send({ status: 'scheduled', scheduled_at: seeds[1].scheduled_at }).expect(200);
  await request(app).get(`${publicPath}/${input.slug}`).expect(404);
  await authorized(request(app).post(`${path}/publish-now`)).expect(200);
  await authorized(request(app).post(`${path}/publish-now`)).expect(200);
  await request(app).get(`${publicPath}/${input.slug}`).expect(200);
  await authorized(request(app).post(`${path}/unpublish`)).send({ status: 'scheduled', scheduled_at: initial }).expect(400);
  await authorized(request(app).post(`${path}/unpublish`)).send({ status: 'draft', scheduled_at: null }).expect(200);
  await request(app).get(`${publicPath}/${input.slug}`).expect(404);
  await authorized(request(app).delete(path)).expect(204);
  await authorized(request(app).get(path)).expect(404);
  const logs = await authorized(request(app).get(`${admin}/logs`)).expect(200);
  expect(logs.body.logs.map(({ action }) => action)).toEqual(['unpublish', 'manual_publish', 'reschedule']);
});