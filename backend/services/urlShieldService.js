'use strict';

/**
 * UrlShieldService — Zero-Cost Real-Time URL Shield (SELIDIKI v1.12)
 *
 * Capabilities (Rp 0):
 *  1. SSRF-Safe Unshorten & Redirect Resolver (manual redirects, max 4 hops, DNS check on EVERY hop)
 *  2. RDAP Domain Age Lookup (`rdap.pandi.id` for `.id`, `rdap.org` global)
 *  3. Optional Google Web Risk Lookup API v1 (`GOOGLE_WEB_RISK_API_KEY`, header `X-Goog-Api-Key`, graceful skip if unset)
 *  4. Optional URLScan.io Public Read-Only Domain Search (`domain:<hostname>` ONLY — never raw URL submit!)
 *  5. Persistent SQLite caching via `liveUrlVerifierRepo` (`live_url_verifier_cache`)
 *
 * Strict DI: routes -> services -> repositories -> sqliteDb
 */

const crypto = require('node:crypto');
const dnsPromises = require('node:dns/promises');
const { isIP } = require('node:net');
const { liveUrlVerifierRepo } = require('../repositories');

const MAX_REDIRECT_HOPS = 4;
const PER_HOP_TIMEOUT_MS = 3000;
const TOTAL_UNSHORTEN_TIMEOUT_MS = 5000;
const RDAP_TIMEOUT_MS = 3000;
const THREAT_API_TIMEOUT_MS = 2500;

const TTL_RDAP_OK_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const TTL_UNSHORTEN_OK_MS = 12 * 60 * 60 * 1000; // 12 hours
const TTL_THREAT_OK_MS = 12 * 60 * 60 * 1000; // 12 hours
const TTL_UNAVAILABLE_MS = 60 * 60 * 1000; // 1 hour

const SHORTENER_DOMAINS = new Set([
  'bit.ly',
  's.id',
  'tinyurl.com',
  't.co',
  'rb.gy',
  'cutt.ly',
  'shorturl.at',
  'rebrand.ly',
  'is.gd',
  'linktr.ee',
  's.shopee.co.id',
  'shp.ee',
  'vt.tiktok.com',
  'vm.tiktok.com',
  'goo.gl',
  'ow.ly',
  'buff.ly',
  'tiny.cc',
  'bl.ink',
  'clk.sh',
  'short.io',
  'wa.link',
  'lnkd.in',
  't.ly',
  'm.me',
  'v.gd',
  'trib.al',
  'soo.gd',
  'bitly.com',
]);

const MULTI_PART_TLDS = new Set([
  'co.id', 'or.id', 'ac.id', 'go.id', 'web.id', 'my.id', 'biz.id',
  'sch.id', 'net.id', 'mil.id', 'ponpes.id', 'desa.id',
  'co.uk', 'org.uk', 'gov.uk', 'ac.uk', 'com.au', 'net.au', 'org.au',
  'co.jp', 'com.sg', 'com.my', 'co.nz', 'com.br',
]);

const RESERVED_HOST_SUFFIXES = /\.(local|internal|localhost|test|example|invalid|home\.arpa)$/i;

function sha256Short(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex').slice(0, 32);
}

function defaultDnsLookup(hostname) {
  return dnsPromises.lookup(hostname, { all: true, verbatim: true });
}

function stripIpv6Zone(ip) {
  const idx = ip.indexOf('%');
  return idx >= 0 ? ip.slice(0, idx) : ip;
}

function expandIpv6(raw) {
  const cleaned = stripIpv6Zone(raw.toLowerCase());
  if (cleaned.startsWith('::ffff:')) {
    const tail = cleaned.slice(7);
    if (isIP(tail) === 4) return { mappedV4: tail };
  }
  const halves = cleaned.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fillCount = halves.length === 2 ? 8 - (left.length + right.length) : 0;
  if (fillCount < 0) return null;
  const groups = [...left, ...Array(fillCount).fill('0'), ...right];
  if (groups.length !== 8) return null;
  const nums = groups.map((g) => Number.parseInt(g, 16));
  if (nums.some((n) => Number.isNaN(n) || n < 0 || n > 0xffff)) return null;
  return { groups: nums };
}

function isPrivateOrReservedIpv4(ip) {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // 192.0.0.0/24, TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast & reserved / broadcast
  return false;
}

function isPrivateOrReservedIp(rawIp) {
  if (!rawIp || typeof rawIp !== 'string') return true;
  const ip = stripIpv6Zone(rawIp.trim().replace(/^\[|\]$/g, ''));
  const family = isIP(ip);
  if (family === 4) return isPrivateOrReservedIpv4(ip);
  if (family === 6) {
    const expanded = expandIpv6(ip);
    if (!expanded) return true;
    if (expanded.mappedV4) return isPrivateOrReservedIpv4(expanded.mappedV4);
    const g = expanded.groups;
    const isAllZero = g.every((x) => x === 0);
    const isLoopback = g.slice(0, 7).every((x) => x === 0) && g[7] === 1;
    if (isAllZero || isLoopback) return true;
    if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
    if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((g[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast
    // 6to4 / NAT64 embedding private IPv4 (64:ff9b::/96)
    if (g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) {
      const v4 = `${g[6] >> 8}.${g[6] & 0xff}.${g[7] >> 8}.${g[7] & 0xff}`;
      if (isPrivateOrReservedIpv4(v4)) return true;
    }
    return false;
  }
  return true;
}

function parseHttpUrlSafe(rawUrl) {
  const input = String(rawUrl || '').trim().replace(/^hxxps?:\/\//i, (m) => m.replace(/^hxxp/i, 'http')).replace(/\[\.\]|\(\.\)/g, '.');
  if (!input || input.length > 2048 || /[\s\u0000-\u001F\u007F]/.test(input)) return null;
  // Reject any explicit non-HTTP(S) scheme immediately (do NOT prefix https:// onto file:, ftp:, data:, etc.)
  if (/^[a-z][a-z0-9+.\-]*:\/\//i.test(input) && !/^https?:\/\//i.test(input)) return null;
  if (/^(?:file|ftp|gopher|javascript|data|dict|ldap|ldaps|sftp|mailto|about|blob|ws|wss|view-source):/i.test(input)) return null;
  const withScheme = /^https?:\/\//i.test(input) ? input : `https://${input}`;
  let parsed;
  try {
    parsed = new URL(withScheme);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) return null;
  if (parsed.username || parsed.password) return null;
  return parsed;
}

function normalizeHost(hostname) {
  return String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
}

function isShortenerHost(hostname) {
  const host = normalizeHost(hostname);
  if (SHORTENER_DOMAINS.has(host)) return true;
  if (host.startsWith('www.') && SHORTENER_DOMAINS.has(host.slice(4))) return true;
  return false;
}

function getRegistrableDomain(hostname) {
  const host = normalizeHost(hostname);
  if (!host || isIP(host)) return null;
  const labels = host.split('.').filter(Boolean);
  if (labels.length < 2) return null;
  if (labels.length === 2) return labels.join('.');
  const lastTwo = labels.slice(-2).join('.');
  if (MULTI_PART_TLDS.has(lastTwo)) {
    return labels.length >= 3 ? labels.slice(-3).join('.') : host;
  }
  return lastTwo;
}

function sanitizeDisplayUrl(parsed) {
  const host = normalizeHost(parsed.hostname);
  const path = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname.slice(0, 120) : '';
  return `${parsed.protocol}//${host}${path}`;
}

function parseCachedPayload(row) {
  if (!row || !row.payload_json) return null;
  try {
    return JSON.parse(row.payload_json);
  } catch {
    return null;
  }
}

async function assertSafePublicUrl(rawUrl, dnsLookup = defaultDnsLookup) {
  const parsed = parseHttpUrlSafe(rawUrl);
  if (!parsed) {
    return { safe: false, reason: 'INVALID_OR_UNSUPPORTED_SCHEME', parsed: null };
  }
  const host = normalizeHost(parsed.hostname);
  if (!host || host === 'localhost' || host === 'metadata.google.internal' || RESERVED_HOST_SUFFIXES.test(host)) {
    return { safe: false, reason: 'SSRF_BLOCKED_HOST', parsed };
  }
  if (isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      return { safe: false, reason: 'SSRF_BLOCKED_IP', parsed };
    }
    return { safe: true, parsed, host };
  }
  // Resolve DNS prior to connecting and fail-closed on any private/reserved answer
  let addresses;
  try {
    addresses = await dnsLookup(host);
  } catch {
    return { safe: false, reason: 'DNS_RESOLUTION_FAILED', parsed, host };
  }
  const list = Array.isArray(addresses) ? addresses : addresses ? [addresses] : [];
  if (list.length === 0) {
    return { safe: false, reason: 'DNS_EMPTY', parsed, host };
  }
  for (const entry of list) {
    const addr = typeof entry === 'string' ? entry : entry?.address;
    if (!addr || isPrivateOrReservedIp(addr)) {
      return { safe: false, reason: 'SSRF_BLOCKED_RESOLVED_IP', parsed, host };
    }
  }
  return { safe: true, parsed, host };
}

function buildRdapSignal(ageDays) {
  if (ageDays === null || ageDays === undefined || !Number.isFinite(ageDays)) return null;
  if (ageDays < 14) {
    return {
      code: 'DOMAIN_VERY_NEW',
      category: 'domain_age',
      weight: 20,
      explanation: `Domain sangat baru didaftarkan (${ageDays} hari lalu) — tingkatkan kewaspadaan sebelum login atau bertransaksi.`,
    };
  }
  if (ageDays <= 30) {
    return {
      code: 'DOMAIN_NEW',
      category: 'domain_age',
      weight: 12,
      explanation: `Domain baru didaftarkan ${ageDays} hari lalu — tingkatkan kewaspadaan dan periksa kanal resmi.`,
    };
  }
  if (ageDays <= 90) {
    return {
      code: 'DOMAIN_RECENT',
      category: 'domain_age',
      weight: 5,
      explanation: `Domain relatif baru didaftarkan (${ageDays} hari lalu). Tetap verifikasi keaslian situs sebelum transaksi.`,
    };
  }
  return null;
}

function createUrlShield({
  repo = liveUrlVerifierRepo,
  fetchImpl = (...args) => global.fetch(...args),
  dnsLookup = defaultDnsLookup,
  env = process.env,
  clock = Date.now,
} = {}) {
  function isEnabled(localOnly = false) {
    if (localOnly) return false;
    if (env.ENABLE_REALTIME_URL_SHIELD === 'false') return false;
    if (env.NODE_ENV === 'test' && env.ENABLE_REALTIME_URL_SHIELD !== 'true') return false;
    return true;
  }

  async function safeCacheGet(key) {
    try {
      return await repo.get(key, clock());
    } catch {
      return null;
    }
  }

  async function safeCachePut(key, flagged, ttlMs, payload) {
    try {
      await repo.put(key, flagged, clock(), ttlMs, payload);
    } catch {
      // Cache persistence failure must not break user lookups
    }
  }

  async function unshortenUrl(rawUrl) {
    const parsedInitial = parseHttpUrlSafe(rawUrl);
    if (!parsedInitial) {
      return {
        isShortener: false,
        ssrfBlocked: true,
        blockReason: 'INVALID_OR_UNSUPPORTED_SCHEME',
        originalUrl: String(rawUrl || '').slice(0, 240),
        finalUrl: null,
        finalDomain: null,
        redirectHops: [],
        cacheHit: false,
      };
    }

    const initialHost = normalizeHost(parsedInitial.hostname);
    const shortener = isShortenerHost(initialHost);
    const originalDisplay = sanitizeDisplayUrl(parsedInitial);

    // Quick SSRF pre-check before touching cache or network (so direct private URLs always block cleanly)
    const initialCheck = await assertSafePublicUrl(parsedInitial.toString(), dnsLookup);
    if (!initialCheck.safe && initialCheck.reason !== 'DNS_RESOLUTION_FAILED' && initialCheck.reason !== 'DNS_EMPTY') {
      return {
        isShortener: shortener,
        ssrfBlocked: true,
        blockReason: initialCheck.reason,
        originalUrl: originalDisplay,
        finalUrl: null,
        finalDomain: null,
        redirectHops: [originalDisplay],
        cacheHit: false,
      };
    }
    if (!initialCheck.safe) {
      return {
        isShortener: shortener,
        ssrfBlocked: false,
        blockReason: null,
        status: 'unavailable',
        originalUrl: originalDisplay,
        finalUrl: originalDisplay,
        finalDomain: initialHost,
        redirectHops: [originalDisplay],
        cacheHit: false,
      };
    }

    // Only follow redirects actively for known shorteners or explicit URLs with redirect-like path
    const cacheKey = `unshorten:${sha256Short(parsedInitial.origin + parsedInitial.pathname + parsedInitial.search)}`;
    const cached = await safeCacheGet(cacheKey);
    const cachedPayload = parseCachedPayload(cached);
    if (cachedPayload) {
      return { ...cachedPayload, cacheHit: true };
    }

    const startTime = clock();
    let currentUrl = parsedInitial.toString();
    const hops = [originalDisplay];
    let ssrfBlocked = false;
    let blockReason = null;
    let finalParsed = parsedInitial;
    let status = 'ok';

    for (let hop = 0; hop < MAX_REDIRECT_HOPS; hop++) {
      const remaining = TOTAL_UNSHORTEN_TIMEOUT_MS - (clock() - startTime);
      if (remaining <= 0) {
        status = 'timeout';
        break;
      }
      const hopTimeout = Math.min(PER_HOP_TIMEOUT_MS, remaining);

      const hopCheck = await assertSafePublicUrl(currentUrl, dnsLookup);
      if (!hopCheck.safe) {
        if (hopCheck.reason.startsWith('SSRF_BLOCKED') || hopCheck.reason === 'INVALID_OR_UNSUPPORTED_SCHEME') {
          ssrfBlocked = true;
          blockReason = hopCheck.reason;
        } else {
          status = 'unavailable';
        }
        break;
      }

      let res;
      try {
        res = await fetchImpl(currentUrl, {
          method: 'HEAD',
          redirect: 'manual',
          signal: AbortSignal.timeout(hopTimeout),
          headers: { 'User-Agent': 'SELIDIKI-UrlShield/1.12 (+https://selidiki.id)' },
        });
        if (res && [400, 403, 405, 501].includes(res.status)) {
          res.body?.cancel?.().catch?.(() => {});
          const remAfterHead = TOTAL_UNSHORTEN_TIMEOUT_MS - (clock() - startTime);
          if (remAfterHead <= 0) {
            status = 'timeout';
            break;
          }
          res = await fetchImpl(currentUrl, {
            method: 'GET',
            redirect: 'manual',
            signal: AbortSignal.timeout(Math.min(PER_HOP_TIMEOUT_MS, remAfterHead)),
            headers: { 'User-Agent': 'SELIDIKI-UrlShield/1.12 (+https://selidiki.id)' },
          });
          res?.body?.cancel?.().catch?.(() => {});
        } else {
          res?.body?.cancel?.().catch?.(() => {});
        }
      } catch {
        status = 'unavailable';
        break;
      }

      const httpStatus = Number(res?.status || 0);
      const location = res?.headers?.get?.('location') || '';
      if ([301, 302, 303, 307, 308].includes(httpStatus) && location) {
        let nextUrl;
        try {
          nextUrl = new URL(location, currentUrl).toString();
        } catch {
          status = 'invalid_redirect';
          break;
        }
        const nextCheck = await assertSafePublicUrl(nextUrl, dnsLookup);
        if (!nextCheck.safe) {
          if (nextCheck.reason.startsWith('SSRF_BLOCKED') || nextCheck.reason === 'INVALID_OR_UNSUPPORTED_SCHEME') {
            ssrfBlocked = true;
            blockReason = nextCheck.reason;
          } else {
            status = 'unavailable';
          }
          break;
        }
        finalParsed = nextCheck.parsed;
        const nextDisplay = sanitizeDisplayUrl(nextCheck.parsed);
        if (hops[hops.length - 1] !== nextDisplay) hops.push(nextDisplay);
        currentUrl = nextUrl;
        continue;
      }
      break;
    }

    const result = {
      isShortener: shortener,
      ssrfBlocked,
      blockReason,
      status,
      originalUrl: originalDisplay,
      finalUrl: ssrfBlocked ? null : sanitizeDisplayUrl(finalParsed),
      finalDomain: ssrfBlocked ? null : normalizeHost(finalParsed.hostname),
      redirectHops: hops,
      cacheHit: false,
    };

    const ttl = status === 'ok' || ssrfBlocked ? TTL_UNSHORTEN_OK_MS : TTL_UNAVAILABLE_MS;
    await safeCachePut(cacheKey, ssrfBlocked, ttl, result);
    return result;
  }

  async function lookupRdapDomainAge(hostname) {
    const regDomain = getRegistrableDomain(hostname);
    if (!regDomain || RESERVED_HOST_SUFFIXES.test(regDomain)) {
      return { rdapStatus: 'skipped', registrableDomain: regDomain, domainAgeDays: null, registeredAt: null, cacheHit: false };
    }

    const cacheKey = `rdap:${regDomain}`;
    const cached = await safeCacheGet(cacheKey);
    const cachedPayload = parseCachedPayload(cached);
    if (cachedPayload) {
      return { ...cachedPayload, cacheHit: true };
    }

    const isId = regDomain.endsWith('.id');
    const endpoints = isId
      ? [`https://rdap.pandi.id/rdap/domain/${encodeURIComponent(regDomain)}`, `https://rdap.org/domain/${encodeURIComponent(regDomain)}`]
      : [`https://rdap.org/domain/${encodeURIComponent(regDomain)}`];

    let registeredAt = null;
    let rdapSource = null;

    for (const endpoint of endpoints) {
      try {
        const res = await fetchImpl(endpoint, {
          method: 'GET',
          redirect: 'follow',
          signal: AbortSignal.timeout(RDAP_TIMEOUT_MS),
          headers: { Accept: 'application/rdap+json, application/json', 'User-Agent': 'SELIDIKI-UrlShield/1.12' },
        });
        if (!res?.ok) {
          res?.body?.cancel?.().catch?.(() => {});
          continue;
        }
        const body = await res.json();
        const events = Array.isArray(body?.events) ? body.events : [];
        const regEvent = events.find((ev) => ['registration', 'creation', 'created'].includes(String(ev?.eventAction || '').toLowerCase()));
        if (regEvent?.eventDate && Number.isFinite(Date.parse(regEvent.eventDate))) {
          registeredAt = new Date(Date.parse(regEvent.eventDate)).toISOString();
          rdapSource = isId && endpoint.includes('pandi.id') ? 'rdap.pandi.id' : 'rdap.org';
          break;
        }
      } catch {
        // Fallback to next RDAP endpoint or graceful unavailable
      }
    }

    if (!registeredAt) {
      const unavailable = {
        rdapStatus: 'unavailable',
        registrableDomain: regDomain,
        domainAgeDays: null,
        registeredAt: null,
        rdapSource: null,
        cacheHit: false,
      };
      await safeCachePut(cacheKey, false, TTL_UNAVAILABLE_MS, unavailable);
      return unavailable;
    }

    const ageDays = Math.max(0, Math.floor((clock() - Date.parse(registeredAt)) / (24 * 60 * 60 * 1000)));
    const okResult = {
      rdapStatus: 'ok',
      registrableDomain: regDomain,
      domainAgeDays: ageDays,
      registeredAt,
      rdapSource,
      cacheHit: false,
    };
    await safeCachePut(cacheKey, ageDays <= 30, TTL_RDAP_OK_MS, okResult);
    return okResult;
  }

  const WEB_RISK_ADVISORY =
    'Peringatan bersifat saran (advisory) yang disediakan oleh Google Web Risk; bukan jaminan mutlak dan tetap memerlukan verifikasi pengguna.';

  async function checkGoogleWebRisk(targetUrl) {
    const apiKey = String(env.GOOGLE_WEB_RISK_API_KEY || '').trim();
    if (!apiKey) return { provider: 'google_web_risk', status: 'skipped_no_key', flagged: false, advisoryNotice: null, cacheHit: false };

    const parsed = parseHttpUrlSafe(targetUrl);
    if (!parsed || isIP(normalizeHost(parsed.hostname))) {
      return { provider: 'google_web_risk', status: 'skipped_invalid', flagged: false, advisoryNotice: null, cacheHit: false };
    }
    const cleanUrl = sanitizeDisplayUrl(parsed);
    const cacheKey = `webrisk:${sha256Short(cleanUrl)}`;
    const cached = await safeCacheGet(cacheKey);
    if (cached) {
      const flagged = Boolean(cached.flagged);
      return {
        provider: 'google_web_risk',
        status: 'ok',
        flagged,
        advisoryNotice: flagged ? WEB_RISK_ADVISORY : null,
        cacheHit: true,
      };
    }

    try {
      const endpoint = new URL('https://webrisk.googleapis.com/v1/uris:search');
      endpoint.searchParams.set('uri', cleanUrl);
      endpoint.searchParams.append('threatTypes', 'MALWARE');
      endpoint.searchParams.append('threatTypes', 'SOCIAL_ENGINEERING');
      endpoint.searchParams.append('threatTypes', 'UNWANTED_SOFTWARE');
      // Use X-Goog-Api-Key header so the API key never appears in URL logs.
      const res = await fetchImpl(endpoint.toString(), {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(THREAT_API_TIMEOUT_MS),
        headers: {
          Accept: 'application/json',
          'X-Goog-Api-Key': apiKey,
        },
      });
      if (!res?.ok) {
        res?.body?.cancel?.().catch?.(() => {});
        await safeCachePut(cacheKey, false, TTL_UNAVAILABLE_MS, { status: 'unavailable' });
        return { provider: 'google_web_risk', status: 'unavailable', flagged: false, advisoryNotice: null, cacheHit: false };
      }
      const body = await res.json();
      const threatTypes = Array.isArray(body?.threat?.threatTypes)
        ? [...new Set(body.threat.threatTypes.filter(Boolean))]
        : [];
      const flagged = threatTypes.length > 0;
      await safeCachePut(cacheKey, flagged, TTL_THREAT_OK_MS, { status: 'ok', threatTypes });
      return {
        provider: 'google_web_risk',
        status: 'ok',
        flagged,
        threatTypes,
        advisoryNotice: flagged ? WEB_RISK_ADVISORY : null,
        cacheHit: false,
      };
    } catch {
      await safeCachePut(cacheKey, false, TTL_UNAVAILABLE_MS, { status: 'unavailable' });
      return { provider: 'google_web_risk', status: 'unavailable', flagged: false, advisoryNotice: null, cacheHit: false };
    }
  }

  async function checkUrlscanPublicDomain(hostname) {
    const apiKey = String(env.URLSCAN_API_KEY || '').trim();
    const enabledByFlag = env.ENABLE_URLSCAN_DOMAIN_SEARCH === 'true';
    if (!apiKey && !enabledByFlag) {
      return { provider: 'urlscan_public', status: 'skipped_disabled', flagged: false, cacheHit: false };
    }
    const host = normalizeHost(hostname);
    if (!host || isIP(host) || RESERVED_HOST_SUFFIXES.test(host)) {
      return { provider: 'urlscan_public', status: 'skipped_invalid', flagged: false, cacheHit: false };
    }
    // Hostname-only read-only search! Never submit raw URLs or paths/query strings.
    const cacheKey = `urlscan:${host}`;
    const cached = await safeCacheGet(cacheKey);
    if (cached) {
      return { provider: 'urlscan_public', status: 'ok', flagged: Boolean(cached.flagged), cacheHit: true };
    }

    try {
      const searchUrl = new URL('https://urlscan.io/api/v1/search/');
      searchUrl.searchParams.set('q', `domain:${host}`);
      searchUrl.searchParams.set('size', '5');
      const headers = { Accept: 'application/json', 'User-Agent': 'SELIDIKI-UrlShield/1.12' };
      if (apiKey) headers['API-Key'] = apiKey;
      const res = await fetchImpl(searchUrl.toString(), {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(THREAT_API_TIMEOUT_MS),
        headers,
      });
      if (!res?.ok) {
        res?.body?.cancel?.().catch?.(() => {});
        await safeCachePut(cacheKey, false, TTL_UNAVAILABLE_MS, { status: 'unavailable' });
        return { provider: 'urlscan_public', status: 'unavailable', flagged: false, cacheHit: false };
      }
      const body = await res.json();
      const rows = Array.isArray(body?.results) ? body.results : [];
      const flagged = rows.some((row) => {
        const pageDomain = normalizeHost(row?.page?.domain || '');
        const domainMatches = pageDomain === host || pageDomain.endsWith(`.${host}`);
        const malOverall = row?.verdicts?.overall?.malicious === true;
        const malScan = row?.verdicts?.urlscan?.malicious === true;
        return domainMatches && (malOverall || malScan);
      });
      await safeCachePut(cacheKey, flagged, TTL_THREAT_OK_MS, { status: 'ok', matchedCount: rows.length });
      return { provider: 'urlscan_public', status: 'ok', flagged, cacheHit: false };
    } catch {
      await safeCachePut(cacheKey, false, TTL_UNAVAILABLE_MS, { status: 'unavailable' });
      return { provider: 'urlscan_public', status: 'unavailable', flagged: false, cacheHit: false };
    }
  }

  /**
   * Step 1: Unshorten/redirect resolve with SSRF protection (called before DB re-check).
   */
  async function resolveTarget(rawUrl) {
    return unshortenUrl(rawUrl);
  }

  /**
   * Step 2: Check RDAP domain age + optional GSB v4 & URLScan.io public domain search.
   */
  async function inspectExternalSignals({ targetUrl, targetDomain, skipThreatApis = false }) {
    const [rdap, webRisk, urlscan] = await Promise.all([
      lookupRdapDomainAge(targetDomain),
      skipThreatApis ? Promise.resolve({ provider: 'google_web_risk', status: 'skipped_local_hit', flagged: false, advisoryNotice: null, cacheHit: false }) : checkGoogleWebRisk(targetUrl),
      skipThreatApis ? Promise.resolve({ provider: 'urlscan_public', status: 'skipped_local_hit', flagged: false, cacheHit: false }) : checkUrlscanPublicDomain(targetDomain),
    ]);

    const signals = [];
    const realtimeFlags = [];
    const rdapSignal = rdap.rdapStatus === 'ok' ? buildRdapSignal(rdap.domainAgeDays) : null;
    if (rdapSignal) signals.push(rdapSignal);
    if (webRisk.flagged) {
      realtimeFlags.push('google_web_risk');
      signals.push({
        code: 'GOOGLE_WEB_RISK_THREAT',
        category: 'phishing_url',
        weight: 75,
        explanation: WEB_RISK_ADVISORY,
      });
    }
    if (urlscan.flagged) {
      realtimeFlags.push('urlscan_public');
      signals.push({
        code: 'URLSCAN_PUBLIC_MALICIOUS',
        category: 'phishing_url',
        weight: 70,
        explanation: 'Domain memiliki riwayat verdict berbahaya pada pencarian publik URLScan.io (domain-only lookup).',
      });
    }

    return {
      rdap,
      webRisk,
      urlscan,
      advisoryNotice: webRisk.flagged ? WEB_RISK_ADVISORY : null,
      realtimeFlags,
      signals,
    };
  }

  return {
    isEnabled,
    resolveTarget,
    unshortenUrl,
    lookupRdapDomainAge,
    checkGoogleWebRisk,
    checkUrlscanPublicDomain,
    inspectExternalSignals,
  };
}

const defaultShield = createUrlShield();

module.exports = {
  createUrlShield,
  isPrivateOrReservedIp,
  isShortenerHost,
  getRegistrableDomain,
  assertSafePublicUrl,
  buildRdapSignal,
  SHORTENER_DOMAINS,
  MAX_REDIRECT_HOPS,
  isEnabled: (localOnly) => defaultShield.isEnabled(localOnly),
  resolveTarget: (rawUrl) => defaultShield.resolveTarget(rawUrl),
  inspectExternalSignals: (args) => defaultShield.inspectExternalSignals(args),
};
