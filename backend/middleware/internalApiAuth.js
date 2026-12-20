const { createHash, timingSafeEqual } = require('node:crypto');

const digest = (key) => createHash('sha256').update(key).digest();

function hasValidInternalApiKey(req) {
  const expected = process.env.SELIDIKI_INTERNAL_API_KEY?.trim();
  const actual = req.get('x-internal-api-key');
  if (!expected || !actual) return false;
  return timingSafeEqual(digest(actual), digest(expected));
}

const INTERNAL_SSR_READ_PATHS = new Set([
  '/api/v1/public/ojk-entities',
  '/api/v1/public/verified-entities',
  '/api/v1/public/banks',
  '/api/v1/public/config',
  '/api/v1/stats/public',
  '/api/v1/radar',
  '/api/v1/blog',
  '/api/v1/blog-sitemap',
]);

function isInternalSsrPublicRead(req) {
  if (req.method !== 'GET') return false;
  const pathname = String(req.originalUrl || req.url || '').split('?')[0].replace(/\/+$/, '');
  const allowed =
    INTERNAL_SSR_READ_PATHS.has(pathname) ||
    pathname.startsWith('/api/v1/public/ojk-entities/') ||
    pathname.startsWith('/api/v1/blog/');
  return allowed && hasValidInternalApiKey(req);
}

function protect(req, res, next) {
  res.set('Cache-Control', 'private, no-store');
  const expected = process.env.SELIDIKI_INTERNAL_API_KEY?.trim();
  const actual = req.get('x-internal-api-key');
  if (!expected) return res.status(503).json({ error: 'Layanan belum dikonfigurasi.' });
  if (!actual) return res.status(401).json({ error: 'Autentikasi diperlukan.' });
  if (!timingSafeEqual(digest(actual), digest(expected))) return res.status(403).json({ error: 'Akses ditolak.' });
  return next();
}

protect.hasValidInternalApiKey = hasValidInternalApiKey;
protect.isInternalSsrPublicRead = isInternalSsrPublicRead;
module.exports = protect;