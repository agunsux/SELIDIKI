// services/threatFeedSyncService.js
/**
 * ThreatFeedSyncService — Free Rp 0 Threat-Intel Ingestion & Deduplication Pipeline.
 *
 * Supported public & regulatory sources:
 *  1. urlhaus_abuse_ch  — URLhaus (abuse.ch) CSV online/recent (+ optional URLHAUS_AUTH_KEY) with automatic
 *                         public URLhaus mirror fallback (malware-filter/urlhaus-filter-online.txt)
 *  2. openphish         — OpenPhish Community Feed (GitHub raw + openphish.com fallback)
 *  3. phishtank         — PhishTank Verified Online CSV.gz (+ optional PHISHTANK_APP_KEY, graceful skip on 403/429)
 *  4. ojk_satgas_pasti  — OJK Satgas PASTI curated official Indonesian illegal entities list
 *                         (pinjol_ilegal, investasi_ilegal, gadai_ilegal) + CSV/JSON/TXT importer
 *
 * Strictly enforces DI: routes -> services -> repositories -> sqliteDb.
 * Zero external HTTP calls during unit tests via injectable `fetchImpl`.
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { threatIntelRepo } = require('../repositories');
const EntityNormalizer = require('../utils/entityNormalizer');

const USER_AGENT = 'SELIDIKI-ThreatIntel/1.4 (+https://selidiki.id; anti-scam-public-beta)';
const DEFAULT_TIMEOUT_MS = 25_000;
const DEFAULT_OJK_SEED_PATH = path.resolve(__dirname, '../seeds/ojk_satgas_pasti.json');

function parsePositiveInt(raw, fallback) {
  const n = Number.parseInt(String(raw ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * Parse a single RFC-4180 CSV line supporting quoted commas and escaped double quotes.
 */
function parseCsvLine(line) {
  const fields = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

/**
 * Fetch remote feed text or gzipped Buffer with timeout and clean error reporting.
 */
async function fetchFeedPayload(url, { fetchImpl = global.fetch, headers = {}, timeoutMs = DEFAULT_TIMEOUT_MS, gunzip = false } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/plain, text/csv, application/gzip, */*',
        ...headers,
      },
      redirect: 'follow',
      signal: controller.signal,
    });

    if (!response.ok) {
      const err = new Error(`HTTP ${response.status} from ${url}`);
      err.statusCode = response.status;
      throw err;
    }

    if (gunzip) {
      const rawBuffer = Buffer.from(await response.arrayBuffer());
      // Detect gzip magic bytes (0x1f 0x8b) so plain-text mock responses in tests also work
      if (rawBuffer.length >= 2 && rawBuffer[0] === 0x1f && rawBuffer[1] === 0x8b) {
        return zlib.gunzipSync(rawBuffer).toString('utf8');
      }
      return rawBuffer.toString('utf8');
    }

    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Parse URLhaus CSV (abuse.ch format) OR public URLhaus online blocklist format.
 */
function parseUrlhausText(rawText, { maxItems = 15000 } = {}) {
  const lines = String(rawText || '').split(/\r?\n/);
  const apkPriority = [];
  const standard = [];
  let fetched = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;

    let rawUrl = null;
    let tags = '';
    let externalRef = null;
    let seenAt = null;

    if (line.includes(',') && (line.startsWith('"') || /^\d+,/.test(line))) {
      // Official URLhaus CSV: id,dateadded,url,url_status,last_online,threat,tags,urlhaus_link,reporter
      const cols = parseCsvLine(line);
      if (cols.length < 3 || cols[0] === 'id') continue;
      rawUrl = (cols[2] || '').trim();
      const urlStatus = (cols[3] || '').trim().toLowerCase();
      if (urlStatus && urlStatus === 'offline') continue;
      seenAt = (cols[4] || cols[1] || '').trim() || null;
      tags = `${cols[5] || ''} ${cols[6] || ''}`.toLowerCase();
      externalRef = (cols[7] || '').trim() || null;
    } else {
      // Public URLhaus online mirror (one domain / IP / URL / host+path per line)
      rawUrl = line;
    }

    if (!rawUrl) continue;
    fetched++;

    try {
      const norm = EntityNormalizer.normalizeUrlOrDomain(rawUrl);
      const isApk = /\.apk\b/i.test(rawUrl) || /\bapk\b/i.test(tags);
      const record = {
        entityType: 'URL_DOMAIN',
        lookupHash: norm.lookupHash,
        maskedDisplay: norm.maskedDisplay,
        riskScore: isApk ? 85 : 75,
        primaryCategory: isApk ? 'phishing_apk' : 'malware_url',
        sourceType: 'threat_feed',
        sourceName: 'urlhaus_abuse_ch',
        normalizedDomain: norm.domain,
        externalRef: externalRef || 'https://urlhaus.abuse.ch/',
        lastSeenAt: seenAt || new Date().toISOString(),
      };
      if (isApk) {
        apkPriority.push(record);
      } else if (standard.length < maxItems) {
        standard.push(record);
      }
    } catch {
      // Skip malformed entry cleanly
    }
  }

  const combined = [...apkPriority, ...standard].slice(0, maxItems);
  return { fetched, records: combined };
}

/**
 * Parse OpenPhish plain text feed (1 URL per line).
 */
function parseOpenPhishText(rawText, { maxItems = 5000 } = {}) {
  const lines = String(rawText || '').split(/\r?\n/);
  const records = [];
  let fetched = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    fetched++;
    if (records.length >= maxItems) continue;

    try {
      const norm = EntityNormalizer.normalizeUrlOrDomain(line);
      records.push({
        entityType: 'URL_DOMAIN',
        lookupHash: norm.lookupHash,
        maskedDisplay: norm.maskedDisplay,
        riskScore: 75,
        primaryCategory: /\.apk\b/i.test(line) ? 'phishing_apk' : 'phishing_url',
        sourceType: 'threat_feed',
        sourceName: 'openphish',
        normalizedDomain: norm.domain,
        externalRef: 'https://openphish.com/',
        lastSeenAt: new Date().toISOString(),
      });
    } catch {
      // Ignore malformed line
    }
  }

  return { fetched, records };
}

/**
 * Parse PhishTank verified online CSV (`phish_id,url,phish_detail_url,submission_time,verified,verification_time,online,target`).
 */
function parsePhishTankCsv(rawText, { maxItems = 15000 } = {}) {
  const lines = String(rawText || '').split(/\r?\n/);
  const records = [];
  let fetched = 0;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx].trim();
    if (!line || line.startsWith('#')) continue;
    const cols = parseCsvLine(line);
    if (idx === 0 && String(cols[0]).toLowerCase() === 'phish_id') continue;
    if (cols.length < 2) continue;

    const rawUrl = (cols[1] || '').trim();
    const verified = (cols[4] || 'yes').trim().toLowerCase();
    const online = (cols[6] || 'yes').trim().toLowerCase();
    if (!rawUrl || verified === 'no' || online === 'no') continue;
    fetched++;
    if (records.length >= maxItems) continue;

    try {
      const norm = EntityNormalizer.normalizeUrlOrDomain(rawUrl);
      const detailUrl = (cols[2] || '').trim() || 'https://phishtank.org/';
      const seenAt = (cols[5] || cols[3] || '').trim() || new Date().toISOString();
      records.push({
        entityType: 'URL_DOMAIN',
        lookupHash: norm.lookupHash,
        maskedDisplay: norm.maskedDisplay,
        riskScore: 75,
        primaryCategory: /\.apk\b/i.test(rawUrl) ? 'phishing_apk' : 'phishing_url',
        sourceType: 'threat_feed',
        sourceName: 'phishtank',
        normalizedDomain: norm.domain,
        externalRef: detailUrl.slice(0, 255),
        lastSeenAt: seenAt,
      });
    } catch {
      // Ignore malformed URL row
    }
  }

  return { fetched, records };
}

/**
 * Parse OJK Satgas PASTI items from JSON, CSV, or line-delimited text (e.g. extracted PDF).
 */
function parseOjkSatgasItems(items, { defaultCategory = 'pinjol_ilegal', defaultRelease = 'OJK Satgas PASTI' } = {}) {
  const allowedCategories = new Set(['pinjol_ilegal', 'investasi_ilegal', 'gadai_ilegal']);
  const records = [];
  let fetched = 0;

  for (const item of items) {
    if (!item) continue;
    const rawName = typeof item === 'string' ? item : item.name || item.entity || item.entitas;
    if (!rawName || String(rawName).trim().length < 2) continue;
    fetched++;

    const rawCat = String(typeof item === 'object' ? item.category || defaultCategory : defaultCategory)
      .trim()
      .toLowerCase();
    const category = allowedCategories.has(rawCat) ? rawCat : defaultCategory;
    const sourceRef =
      typeof item === 'object' && item.sourceRef
        ? String(item.sourceRef).trim()
        : `${defaultRelease} (${category})`;
    const releasePeriod =
      typeof item === 'object' && item.releasePeriod ? String(item.releasePeriod).trim() : null;
    const fullRef = releasePeriod && !sourceRef.includes(releasePeriod)
      ? `${sourceRef} [${releasePeriod}]`
      : sourceRef;

    const allNames = [
      String(rawName).trim(),
      ...(typeof item === 'object' && Array.isArray(item.aliases) ? item.aliases : []),
    ];

    for (const candidateName of allNames) {
      try {
        const norm = EntityNormalizer.normalizeEntityName(candidateName);
        records.push({
          entityType: 'ILLEGAL_ENTITY',
          lookupHash: norm.lookupHash,
          maskedDisplay: norm.displayName,
          riskScore: 80,
          primaryCategory: category,
          sourceType: 'regulatory_list',
          sourceName: 'ojk_satgas_pasti',
          normalizedName: norm.normalizedName,
          externalRef: fullRef.slice(0, 255),
          lastSeenAt: new Date().toISOString(),
        });
      } catch {
        // Ignore too-short alias
      }
    }

    // Optional associated domains/URLs if provided by OJK release
    const rawUrls = typeof item === 'object'
      ? [
          ...(Array.isArray(item.domains) ? item.domains : []),
          ...(Array.isArray(item.urls) ? item.urls : []),
          ...(item.domain ? [item.domain] : []),
          ...(item.url ? [item.url] : []),
        ]
      : [];

    for (const u of rawUrls) {
      try {
        const normUrl = EntityNormalizer.normalizeUrlOrDomain(String(u));
        records.push({
          entityType: 'URL_DOMAIN',
          lookupHash: normUrl.lookupHash,
          maskedDisplay: normUrl.maskedDisplay,
          riskScore: 80,
          primaryCategory: category,
          sourceType: 'regulatory_list',
          sourceName: 'ojk_satgas_pasti',
          normalizedName: null,
          normalizedDomain: normUrl.domain,
          externalRef: fullRef.slice(0, 255),
          lastSeenAt: new Date().toISOString(),
        });
      } catch {
        // Ignore invalid domain
      }
    }
  }

  return { fetched, records };
}

function loadOjkItemsFromFile(filePath, { defaultCategory = 'pinjol_ilegal' } = {}) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const ext = path.extname(filePath).toLowerCase();

  if (ext === '.json') {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
    if (Array.isArray(parsed.items)) return parsed.items;
    return [];
  }

  if (ext === '.csv') {
    const lines = raw.split(/\r?\n/).filter((l) => l.trim());
    const items = [];
    for (let i = 0; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      if (i === 0 && /^(name|nama|entitas)/i.test(String(cols[0] || '').trim())) continue;
      if (!cols[0] || !cols[0].trim()) continue;
      items.push({
        name: cols[0].trim(),
        category: (cols[1] || defaultCategory).trim(),
        domain: (cols[2] || '').trim() || undefined,
        releasePeriod: (cols[3] || '').trim() || undefined,
        sourceRef: (cols[4] || '').trim() || undefined,
      });
    }
    return items;
  }

  // Plain text / extracted PDF lines (1 entity name per line, skip numbered prefixes like "1. ")
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^\d+[\.\)\-\s]+/, '').trim())
    .filter((line) => line.length >= 3 && !line.startsWith('#'))
    .map((name) => ({ name, category: defaultCategory }));
}

class ThreatFeedSyncService {
  static async syncUrlhaus({ fetchImpl = global.fetch, maxItems } = {}) {
    const startedAt = new Date().toISOString();
    const startMs = Date.now();
    const limit = maxItems || parsePositiveInt(process.env.URLHAUS_MAX_ITEMS, 15000);
    const authKey = (process.env.URLHAUS_AUTH_KEY || '').trim();

    const candidateUrls = [];
    if (process.env.URLHAUS_FEED_URL?.trim()) {
      candidateUrls.push(process.env.URLHAUS_FEED_URL.trim());
    }
    if (authKey) {
      candidateUrls.push(`https://urlhaus-api.abuse.ch/v2/files/exports/${authKey}/csv_online/`);
    }
    candidateUrls.push(
      'https://urlhaus.abuse.ch/downloads/csv_online/',
      'https://urlhaus.abuse.ch/downloads/csv_recent/',
      'https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-online.txt',
      'https://curbengh.github.io/malware-filter/urlhaus-filter-online.txt'
    );

    let lastErr = null;
    let activeUrl = null;
    let payloadText = null;

    for (const url of candidateUrls) {
      try {
        const headers = authKey && url.includes('abuse.ch') ? { 'Auth-Key': authKey } : {};
        payloadText = await fetchFeedPayload(url, { fetchImpl, headers });
        activeUrl = url;
        break;
      } catch (err) {
        lastErr = err;
      }
    }

    if (!payloadText) {
      const finishedAt = new Date().toISOString();
      const summary = {
        source: 'urlhaus_abuse_ch',
        label: 'URLhaus (abuse.ch)',
        status: 'SKIPPED',
        feedUrl: candidateUrls[0],
        recordsFetched: 0,
        recordsIngested: 0,
        recordsUpdated: 0,
        recordsSkipped: 0,
        durationMs: Date.now() - startMs,
        errorMessage: lastErr?.message || 'URLhaus feed unavailable',
      };
      await threatIntelRepo.recordSyncRun({
        sourceName: summary.source,
        sourceLabel: summary.label,
        feedUrl: summary.feedUrl,
        status: summary.status,
        durationMs: summary.durationMs,
        errorMessage: summary.errorMessage,
        startedAt,
        finishedAt,
      });
      return summary;
    }

    const { fetched, records } = parseUrlhausText(payloadText, { maxItems: limit });
    const { ingested, updated, skipped } = await threatIntelRepo.upsertThreatEntitiesBatch(records);
    await threatIntelRepo.pruneSourceExcess('urlhaus_abuse_ch', limit);

    const finishedAt = new Date().toISOString();
    const summary = {
      source: 'urlhaus_abuse_ch',
      label: 'URLhaus (abuse.ch)',
      status: 'SUCCESS',
      feedUrl: activeUrl,
      recordsFetched: fetched,
      recordsIngested: ingested,
      recordsUpdated: updated,
      recordsSkipped: skipped,
      durationMs: Date.now() - startMs,
      errorMessage: null,
    };

    await threatIntelRepo.recordSyncRun({
      sourceName: summary.source,
      sourceLabel: summary.label,
      feedUrl: summary.feedUrl,
      status: summary.status,
      recordsFetched: summary.recordsFetched,
      recordsIngested: summary.recordsIngested,
      recordsUpdated: summary.recordsUpdated,
      recordsSkipped: summary.recordsSkipped,
      durationMs: summary.durationMs,
      startedAt,
      finishedAt,
    });
    return summary;
  }

  static async syncOpenPhish({ fetchImpl = global.fetch, maxItems } = {}) {
    const startedAt = new Date().toISOString();
    const startMs = Date.now();
    const limit = maxItems || parsePositiveInt(process.env.OPENPHISH_MAX_ITEMS, 5000);

    const candidateUrls = [
      ...(process.env.OPENPHISH_FEED_URL?.trim() ? [process.env.OPENPHISH_FEED_URL.trim()] : []),
      'https://raw.githubusercontent.com/openphish/public_feed/refs/heads/main/feed.txt',
      'https://openphish.com/feed.txt',
    ];

    let lastErr = null;
    let activeUrl = null;
    let payloadText = null;

    for (const url of candidateUrls) {
      try {
        payloadText = await fetchFeedPayload(url, { fetchImpl });
        activeUrl = url;
        break;
      } catch (err) {
        lastErr = err;
      }
    }

    if (!payloadText) {
      const finishedAt = new Date().toISOString();
      const summary = {
        source: 'openphish',
        label: 'OpenPhish Community',
        status: 'SKIPPED',
        feedUrl: candidateUrls[0],
        recordsFetched: 0,
        recordsIngested: 0,
        recordsUpdated: 0,
        recordsSkipped: 0,
        durationMs: Date.now() - startMs,
        errorMessage: lastErr?.message || 'OpenPhish feed unavailable',
      };
      await threatIntelRepo.recordSyncRun({
        sourceName: summary.source,
        sourceLabel: summary.label,
        feedUrl: summary.feedUrl,
        status: summary.status,
        durationMs: summary.durationMs,
        errorMessage: summary.errorMessage,
        startedAt,
        finishedAt,
      });
      return summary;
    }

    const { fetched, records } = parseOpenPhishText(payloadText, { maxItems: limit });
    const { ingested, updated, skipped } = await threatIntelRepo.upsertThreatEntitiesBatch(records);
    await threatIntelRepo.pruneSourceExcess('openphish', limit);

    const finishedAt = new Date().toISOString();
    const summary = {
      source: 'openphish',
      label: 'OpenPhish Community',
      status: 'SUCCESS',
      feedUrl: activeUrl,
      recordsFetched: fetched,
      recordsIngested: ingested,
      recordsUpdated: updated,
      recordsSkipped: skipped,
      durationMs: Date.now() - startMs,
      errorMessage: null,
    };

    await threatIntelRepo.recordSyncRun({
      sourceName: summary.source,
      sourceLabel: summary.label,
      feedUrl: summary.feedUrl,
      status: summary.status,
      recordsFetched: summary.recordsFetched,
      recordsIngested: summary.recordsIngested,
      recordsUpdated: summary.recordsUpdated,
      recordsSkipped: summary.recordsSkipped,
      durationMs: summary.durationMs,
      startedAt,
      finishedAt,
    });
    return summary;
  }

  static async syncPhishTank({ fetchImpl = global.fetch, maxItems } = {}) {
    const startedAt = new Date().toISOString();
    const startMs = Date.now();
    const limit = maxItems || parsePositiveInt(process.env.PHISHTANK_MAX_ITEMS, 15000);
    const appKey = (process.env.PHISHTANK_APP_KEY || '').trim();

    const feedUrl = process.env.PHISHTANK_FEED_URL?.trim()
      || (appKey
        ? `https://data.phishtank.com/data/${appKey}/online-valid.csv.gz`
        : 'https://data.phishtank.com/data/online-valid.csv.gz');

    let payloadText = null;
    let errorMessage = null;

    try {
      payloadText = await fetchFeedPayload(feedUrl, { fetchImpl, gunzip: true, timeoutMs: 35_000 });
    } catch (err) {
      // Graceful skip on 403 / 429 / timeout without failing other feeds
      errorMessage = err?.message || 'PhishTank feed unavailable';
    }

    if (!payloadText) {
      const finishedAt = new Date().toISOString();
      const summary = {
        source: 'phishtank',
        label: 'PhishTank Verified',
        status: 'SKIPPED',
        feedUrl: feedUrl.replace(appKey || '__NO_KEY__', '[REDACTED]'),
        recordsFetched: 0,
        recordsIngested: 0,
        recordsUpdated: 0,
        recordsSkipped: 0,
        durationMs: Date.now() - startMs,
        errorMessage,
      };
      await threatIntelRepo.recordSyncRun({
        sourceName: summary.source,
        sourceLabel: summary.label,
        feedUrl: summary.feedUrl,
        status: summary.status,
        durationMs: summary.durationMs,
        errorMessage: summary.errorMessage,
        startedAt,
        finishedAt,
      });
      return summary;
    }

    const { fetched, records } = parsePhishTankCsv(payloadText, { maxItems: limit });
    const { ingested, updated, skipped } = await threatIntelRepo.upsertThreatEntitiesBatch(records);
    await threatIntelRepo.pruneSourceExcess('phishtank', limit);

    const finishedAt = new Date().toISOString();
    const safeFeedUrl = appKey ? feedUrl.replace(appKey, '[REDACTED]') : feedUrl;
    const summary = {
      source: 'phishtank',
      label: 'PhishTank Verified',
      status: 'SUCCESS',
      feedUrl: safeFeedUrl,
      recordsFetched: fetched,
      recordsIngested: ingested,
      recordsUpdated: updated,
      recordsSkipped: skipped,
      durationMs: Date.now() - startMs,
      errorMessage: null,
    };

    await threatIntelRepo.recordSyncRun({
      sourceName: summary.source,
      sourceLabel: summary.label,
      feedUrl: summary.feedUrl,
      status: summary.status,
      recordsFetched: summary.recordsFetched,
      recordsIngested: summary.recordsIngested,
      recordsUpdated: summary.recordsUpdated,
      recordsSkipped: summary.recordsSkipped,
      durationMs: summary.durationMs,
      startedAt,
      finishedAt,
    });
    return summary;
  }

  static async syncOjkSatgasPasti({ filePath = null, defaultCategory = 'pinjol_ilegal' } = {}) {
    const startedAt = new Date().toISOString();
    const startMs = Date.now();
    const targetPath = filePath || process.env.OJK_FEED_PATH?.trim() || DEFAULT_OJK_SEED_PATH;

    if (!fs.existsSync(targetPath)) {
      const finishedAt = new Date().toISOString();
      const summary = {
        source: 'ojk_satgas_pasti',
        label: 'OJK Satgas PASTI',
        status: 'SKIPPED',
        feedUrl: path.basename(targetPath),
        recordsFetched: 0,
        recordsIngested: 0,
        recordsUpdated: 0,
        recordsSkipped: 0,
        durationMs: Date.now() - startMs,
        errorMessage: `OJK seed file not found: ${path.basename(targetPath)}`,
      };
      await threatIntelRepo.recordSyncRun({
        sourceName: summary.source,
        sourceLabel: summary.label,
        feedUrl: summary.feedUrl,
        status: summary.status,
        durationMs: summary.durationMs,
        errorMessage: summary.errorMessage,
        startedAt,
        finishedAt,
      });
      return summary;
    }

    const rawItems = loadOjkItemsFromFile(targetPath, { defaultCategory });
    const { fetched, records } = parseOjkSatgasItems(rawItems, { defaultCategory });
    const { ingested, updated, skipped } = await threatIntelRepo.upsertThreatEntitiesBatch(records);

    const finishedAt = new Date().toISOString();
    const summary = {
      source: 'ojk_satgas_pasti',
      label: 'OJK Satgas PASTI',
      status: 'SUCCESS',
      feedUrl: `seed:${path.basename(targetPath)}`,
      recordsFetched: fetched,
      recordsIngested: ingested,
      recordsUpdated: updated,
      recordsSkipped: skipped,
      durationMs: Date.now() - startMs,
      errorMessage: null,
    };

    await threatIntelRepo.recordSyncRun({
      sourceName: summary.source,
      sourceLabel: summary.label,
      feedUrl: summary.feedUrl,
      status: summary.status,
      recordsFetched: summary.recordsFetched,
      recordsIngested: summary.recordsIngested,
      recordsUpdated: summary.recordsUpdated,
      recordsSkipped: summary.recordsSkipped,
      durationMs: summary.durationMs,
      startedAt,
      finishedAt,
    });
    return summary;
  }

  /**
   * Run all free threat-intel feeds sequentially (keeps peak memory low on 2 GB VPS).
   * Graceful per-source fault isolation: failure or rate-limit on one feed never aborts others.
   */
  static async syncAllFeeds({
    sources = ['ojk_satgas_pasti', 'openphish', 'urlhaus_abuse_ch', 'phishtank'],
    fetchImpl = global.fetch,
    ojkFilePath = null,
    limits = {},
  } = {}) {
    const startedAt = new Date().toISOString();
    const results = [];

    for (const src of sources) {
      if (src === 'ojk_satgas_pasti') {
        results.push(await ThreatFeedSyncService.syncOjkSatgasPasti({ filePath: ojkFilePath }));
      } else if (src === 'openphish') {
        results.push(await ThreatFeedSyncService.syncOpenPhish({ fetchImpl, maxItems: limits.openphish }));
      } else if (src === 'urlhaus_abuse_ch') {
        results.push(await ThreatFeedSyncService.syncUrlhaus({ fetchImpl, maxItems: limits.urlhaus }));
      } else if (src === 'phishtank') {
        results.push(await ThreatFeedSyncService.syncPhishTank({ fetchImpl, maxItems: limits.phishtank }));
      }
    }

    const totalIngested = results.reduce((sum, r) => sum + r.recordsIngested, 0);
    const totalUpdated = results.reduce((sum, r) => sum + r.recordsUpdated, 0);
    const succeeded = results.filter((r) => r.status === 'SUCCESS').length;

    return {
      startedAt,
      finishedAt: new Date().toISOString(),
      sourcesAttempted: results.length,
      sourcesSucceeded: succeeded,
      totalIngested,
      totalUpdated,
      results,
    };
  }
}

ThreatFeedSyncService.parseCsvLine = parseCsvLine;
ThreatFeedSyncService.parseUrlhausText = parseUrlhausText;
ThreatFeedSyncService.parseOpenPhishText = parseOpenPhishText;
ThreatFeedSyncService.parsePhishTankCsv = parsePhishTankCsv;
ThreatFeedSyncService.parseOjkSatgasItems = parseOjkSatgasItems;
ThreatFeedSyncService.loadOjkItemsFromFile = loadOjkItemsFromFile;

module.exports = ThreatFeedSyncService;
