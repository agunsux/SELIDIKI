const express = require('express');
const protect = require('../middleware/internalApiAuth');
const defaultService = require('../services/blogService');

const privateResponse = (res) => res.set('Cache-Control', 'private, no-store');
const missing = (res) => privateResponse(res).status(404).json({ error: 'Artikel tidak ditemukan.' });

function createBlogRoutes(service = defaultService) {
  const router = express.Router();
  const wrap = (fn) => async (req, res, next) => {
    try { await fn(req, res); }
    catch (error) {
      privateResponse(res);
      if (error.status === 400) return res.status(400).json({ error: error.message });
      if (error.code?.startsWith('SQLITE_CONSTRAINT') && error.message.includes('blog_posts.slug')) {
        return res.status(409).json({ error: 'Slug sudah dipakai.' });
      }
      return next(error);
    }
  };
  const byId = (fn) => wrap((req, res) => /^[1-9]\d{0,14}$/.test(req.params.id) ? fn(req, res, Number(req.params.id)) : missing(res));
  const respond = (res, row) => row ? res.json(row) : missing(res);
  router.get('/blog', wrap(async (req, res) => {
    const data = await service.listPublic(req.query);
    res.set('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300').json(data);
  }));
  router.get('/blog-sitemap', wrap(async (_req, res) => privateResponse(res).json(await service.sitemap())));
  router.get('/blog/:slug', wrap(async (req, res) => respond(privateResponse(res), await service.detailPublic(req.params.slug))));
  router.post('/internal/blog/publish-due', protect, wrap(async (_req, res) => res.json(await service.publishDueScheduledPosts('github_actions'))));
  router.use('/admin/blog', protect);
  router.get('/admin/blog', wrap(async (req, res) => res.json(await service.listAdmin(req.query))));
  router.get('/admin/blog/logs', wrap(async (_req, res) => res.json({ logs: await service.logs() })));
  router.post('/admin/blog/publish-due', wrap(async (_req, res) => res.json(await service.publishDueScheduledPosts('admin'))));
  router.post('/admin/blog', wrap(async (req, res) => res.status(201).json(await service.save(null, req.body))));
  router.get('/admin/blog/:id', byId(async (_req, res, id) => respond(res, await service.get(id))));
  router.put('/admin/blog/:id', byId(async (req, res, id) => respond(res, await service.save(id, req.body))));
  router.post('/admin/blog/:id/publish-now', byId(async (_req, res, id) => respond(res, await service.save(id, {}, 'publish'))));
  router.post('/admin/blog/:id/unpublish', byId(async (req, res, id) => respond(res, await service.save(id, req.body, 'unpublish'))));
  router.delete('/admin/blog/:id', byId(async (_req, res, id) => (await service.remove(id)) ? res.status(204).end() : missing(res)));
  return router;
}

module.exports = { createBlogRoutes };