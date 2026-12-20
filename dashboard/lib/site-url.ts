import 'server-only';

const DEFAULT_ORIGIN =
  process.env.NODE_ENV === 'production' ? 'https://selidiki.id' : 'http://localhost:3000';

function parseOrigin(raw: string | undefined): URL | undefined {
  const trimmed = raw?.trim();
  if (!trimmed || trimmed.includes('*')) return undefined;
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed);
  const candidate = hasScheme
    ? trimmed
    : `${/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(trimmed) ? 'http' : 'https'}://${trimmed}`;
  try {
    const url = new URL(candidate);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) {
      return undefined;
    }
    if (url.pathname !== '/' || url.search || url.hash) {
      return undefined;
    }
    return new URL(url.origin);
  } catch {
    return undefined;
  }
}

/**
 * Resolve the canonical public origin on the server without exposing NEXT_PUBLIC_* env vars.
 */
export function getSiteUrl(): URL {
  const vercelHosts = process.env.VERCEL_ENV === 'preview'
    ? [process.env.VERCEL_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]
    : [process.env.VERCEL_PROJECT_PRODUCTION_URL, process.env.VERCEL_URL];

  const candidates = [
    process.env.APP_BASE_URL,
    process.env.SELIDIKI_SITE_URL,
    ...vercelHosts,
  ];

  for (const candidate of candidates) {
    const parsed = parseOrigin(candidate);
    if (parsed) return parsed;
  }
  return new URL(DEFAULT_ORIGIN);
}

export function getSiteOrigin(): string {
  return getSiteUrl().origin;
}
