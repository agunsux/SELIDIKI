const DEV_DEFAULT_ORIGINS = ['http://localhost:5173', 'http://localhost:3000'];

function normalizeOrigin(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('*')) return null;
  try {
    const url = new URL(trimmed);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) {
      return null;
    }
    if (url.pathname !== '/' || url.search || url.hash) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

function parseCorsOrigins(raw = process.env.CORS_ORIGIN, nodeEnv = process.env.NODE_ENV) {
  const entries = typeof raw === 'string'
    ? raw.split(',').map((entry) => entry.trim()).filter(Boolean)
    : [];

  if (entries.length > 0) {
    return [...new Set(entries.map(normalizeOrigin).filter(Boolean))];
  }
  return nodeEnv === 'production' ? [] : [...DEV_DEFAULT_ORIGINS];
}

function validateCorsOrigins(raw = process.env.CORS_ORIGIN) {
  const entries = typeof raw === 'string'
    ? raw.split(',').map((entry) => entry.trim()).filter(Boolean)
    : [];
  return entries.length > 0 && entries.every((entry) => normalizeOrigin(entry) !== null);
}

module.exports = {
  DEV_DEFAULT_ORIGINS,
  normalizeOrigin,
  parseCorsOrigins,
  validateCorsOrigins,
};
