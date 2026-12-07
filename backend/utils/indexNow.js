'use strict';

const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
const KEY_PATTERN = /^[a-zA-Z0-9-]{8,128}$/;

function validateIndexNowKey(rawKey) {
  if (typeof rawKey !== 'string') return null;
  const trimmed = rawKey.trim();
  return KEY_PATTERN.test(trimmed) ? trimmed : null;
}

function normalizeSiteOrigin(rawOrigin) {
  const candidate = String(rawOrigin || 'https://selidiki.id').trim();
  const url = new URL(candidate);
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Invalid site origin for IndexNow');
  }
  return url;
}

function buildIndexNowPayload({ origin = 'https://selidiki.id', key, urls = [] }) {
  const validKey = validateIndexNowKey(key);
  if (!validKey) {
    throw new Error('Invalid INDEXNOW_KEY (must be 8-128 alphanumeric or hyphen characters)');
  }
  const siteUrl = normalizeSiteOrigin(origin);
  const host = siteUrl.host;
  const keyLocation = `${siteUrl.origin}/${validKey}.txt`;

  const uniqueUrls = [];
  const seen = new Set();
  for (const rawUrl of urls) {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) continue;
    try {
      const parsed = new URL(rawUrl.trim(), siteUrl.origin);
      if (parsed.host !== host) continue;
      const href = parsed.toString();
      if (!seen.has(href)) {
        seen.add(href);
        uniqueUrls.push(href);
      }
    } catch {
      // Skip malformed URL
    }
  }

  return {
    host,
    key: validKey,
    keyLocation,
    urlList: uniqueUrls.slice(0, 10_000),
  };
}

async function submitIndexNow({
  origin = 'https://selidiki.id',
  key = process.env.INDEXNOW_KEY,
  urls = [],
  fetchImpl = global.fetch,
  endpoint = INDEXNOW_ENDPOINT,
  timeoutMs = 10_000,
} = {}) {
  const validKey = validateIndexNowKey(key);
  if (!validKey) {
    return {
      status: 'SKIPPED',
      reason: 'INDEXNOW_KEY is not configured or invalid',
      submitted: 0,
    };
  }

  const payload = buildIndexNowPayload({ origin, key: validKey, urls });
  if (payload.urlList.length === 0) {
    return {
      status: 'SKIPPED',
      reason: 'No valid URLs to submit',
      submitted: 0,
    };
  }

  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Accept: 'application/json, text/plain, */*',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    throw new Error(`IndexNow HTTP ${response.status}`);
  }

  return {
    status: 'SUBMITTED',
    httpStatus: response.status,
    submitted: payload.urlList.length,
    keyLocation: payload.keyLocation,
  };
}

module.exports = {
  INDEXNOW_ENDPOINT,
  validateIndexNowKey,
  buildIndexNowPayload,
  submitIndexNow,
};
