'use strict';

const { liveUrlVerifierRepo } = require('../repositories');
const { normalizeUrlOrDomain } = require('../utils/entityNormalizer');
const { isIP } = require('node:net');

function createVerifier({ repo = liveUrlVerifierRepo, fetchImpl = (...args) => global.fetch(...args), env = process.env, clock = Date.now } = {}) {
  const lastCall = new Map();
  return async function verify(raw) {
    if (env.ENABLE_NONCOMMERCIAL_URL_VERIFIERS !== 'true' || env.MONETIZATION_ENABLED === 'true') return [];
    const keys = [env.GOOGLE_SAFE_BROWSING_API_KEY, env.VIRUSTOTAL_API_KEY];
    if (!keys.some(Boolean)) return [];
    // Origin-only: do not share credentials, paths, query strings or private hosts.
    let origin;
    try {
      const parsed = new URL(raw.includes('://') ? raw : `https://${raw}`);
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.port ||
          parsed.search || parsed.hash || isIP(parsed.hostname) || /\.(local|internal|test|example|invalid|localhost)$/.test(parsed.hostname)) return [];
      origin = parsed.origin + '/';
    } catch { return []; }
    const results = await Promise.all(['google_safe_browsing', 'virustotal'].map(async (provider, index) => {
      const apiKey = keys[index];
      if (!apiKey) return null;
      const now = clock();
      try {
        const cacheKey = `${provider}:${normalizeUrlOrDomain(origin).lookupHash}:${new URL(origin).protocol}`;
        const cached = await repo.get(cacheKey, now);
        if (cached) return cached.flagged ? provider : null;
        if (now - (lastCall.get(provider) ?? -Infinity) < 20_000) return null;
        lastCall.set(provider, now);
        const google = index === 0;
        const url = google ? new URL('https://safebrowsing.googleapis.com/v5alpha1/urls:search')
          : new URL(`https://www.virustotal.com/api/v3/urls/${Buffer.from(origin).toString('base64url')}`);
        if (google) {
          url.searchParams.set('key', apiKey);
          url.searchParams.set('urls', origin);
        }
        const response = await fetchImpl(url, {
          headers: google ? { Accept: 'application/json' } : { 'x-apikey': apiKey },
          redirect: 'error', signal: AbortSignal.timeout(1800),
        });
        if (!response.ok) return null;
        const body = await response.json();
        const flagged = google ? Array.isArray(body.threats) && body.threats.length > 0
          : Number(body.data?.attributes?.last_analysis_stats?.malicious) >= 2;
        const upstreamTtl = Number.parseFloat(body.cacheDuration) * 1000;
        const ttl = google ? Math.min(29 * 60_000, upstreamTtl || 0) : 24 * 60 * 60_000;
        if (ttl > 0) await repo.put(cacheKey, flagged, now, ttl).catch(() => {});
        return flagged ? provider : null;
      } catch { return null; }
    }));
    return results.filter(Boolean);
  };
}

module.exports = { createVerifier, verify: createVerifier() };