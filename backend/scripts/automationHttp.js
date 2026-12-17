'use strict';

const { setTimeout: sleep } = require('node:timers/promises');

class AutomationError extends Error {}
const clean = (value = '') => value.replace(/[\r\n]/g, '').trim();
const retryableStatus = new Set([429, 502, 503, 504]);
const retryableCode = new Set([
  'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'UND_ERR_SOCKET',
]);

function createAutomationClient(env, { fetchImpl = global.fetch, delay = sleep, warn = () => {} } = {}) {
  const rawUrl = clean(env.SELIDIKI_API_URL);
  const key = clean(env.SELIDIKI_INTERNAL_API_KEY);
  if (!rawUrl || !key) throw new AutomationError('Required SELIDIKI API secrets are missing');
  let origin;
  try {
    const url = new URL(rawUrl);
    if (!rawUrl.startsWith('https://') || /\s/.test(rawUrl) || url.username || url.password ||
        url.pathname !== '/' || url.search || url.hash || /[^\x21-\x7e]/.test(key)) throw new Error();
    origin = url.origin;
  } catch {
    throw new AutomationError('Invalid SELIDIKI API HTTPS origin or key format');
  }

  return async (path, { body, timeoutMs = 20000 } = {}) => {
    const url = new URL(path, origin);
    if (url.origin !== origin) throw new AutomationError('Invalid SELIDIKI API endpoint');
    const isPost = body !== undefined;
    const init = isPost ? {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-internal-api-key': key },
      body: JSON.stringify(body),
    } : { method: 'GET' };
    const backoff = [5000, 15000, 30000];
    for (let attempt = 0; attempt <= backoff.length; attempt++) {
      let retriable = false;
      let retryAfter = 0;
      let reason;
      try {
        const response = await fetchImpl(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
        if (!response.ok) {
          await response.body?.cancel().catch(() => {});
          reason = `HTTP ${response.status}`;
          retriable = retryableStatus.has(response.status);
          const retryHeader = response.headers?.get('retry-after');
          if (retryHeader) {
            retryAfter = /^\d+$/.test(retryHeader) ? Number(retryHeader) * 1000 : Date.parse(retryHeader) - Date.now();
            // Don't retry earlier than requested or wait indefinitely inside a scheduled job.
            if (retryAfter > 60000) retriable = false;
          }
        } else {
          return await response.json();
        }
      } catch (error) {
        retriable = error.name === 'TimeoutError' || retryableCode.has(error.cause?.code ?? error.code);
        reason = retriable ? 'temporary network error' : 'request or JSON response invalid';
      }
      if (!retriable || attempt === backoff.length) {
        throw new AutomationError(`${path}: ${reason} (attempt ${attempt + 1})`);
      }
      const wait = Math.max(backoff[attempt], retryAfter || 0);
      warn(`${path}: ${reason}; retry in ${wait / 1000}s`);
      await delay(wait);
    }
  };
}

module.exports = { AutomationError, clean, createAutomationClient };