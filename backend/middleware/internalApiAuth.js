const { createHash, timingSafeEqual } = require('node:crypto');

const digest = (key) => createHash('sha256').update(key).digest();
module.exports = function protect(req, res, next) {
  res.set('Cache-Control', 'private, no-store');
  const expected = process.env.SELIDIKI_INTERNAL_API_KEY?.trim();
  const actual = req.get('x-internal-api-key');
  if (!expected) return res.status(503).json({ error: 'Layanan belum dikonfigurasi.' });
  if (!actual) return res.status(401).json({ error: 'Autentikasi diperlukan.' });
  if (!timingSafeEqual(digest(actual), digest(expected))) return res.status(403).json({ error: 'Akses ditolak.' });
  return next();
};