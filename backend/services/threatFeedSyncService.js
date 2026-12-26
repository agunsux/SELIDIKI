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
const { evidenceUrl, extractAttachment, parseAttachmentUrls } = require('../utils/regulatoryAttachment');
const verifiedService = require('./verifiedEntityService');

const USER_AGENT = 'SELIDIKI-ThreatIntel/1.4 (+https://selidiki.id; anti-scam-public-beta)';
const DEFAULT_TIMEOUT_MS = 25_000;
const DEFAULT_OJK_SEED_PATH = path.resolve(__dirname, '../seeds/ojk_satgas_pasti.json');
const HAGEZI_URL = 'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/tif.mini-onlydomains.txt';
const HAGEZI_CAP = 12_000;
const CERT_PL_URL = 'https://hole.cert.pl/domains/domains.txt';
const CERT_PL_CAP = 6_000;
const PHISHING_ARMY_URLS = [
  'https://phishing.army/download/phishing_army_blocklist_extended.txt',
  'https://phishing.army/download/phishing_army_blocklist.txt',
];
const PHISHING_ARMY_CAP = 6_000;
const FEED_LICENSE_REGISTRY = Object.freeze({
  ojk_satgas_pasti: {
    commercialAllowed: true,
    licenseNote: 'Rilis resmi publik OJK Satgas PASTI (pengawasan publik RI).',
  },
  bappebti_illegal: {
    commercialAllowed: true,
    licenseNote: 'Rilis resmi publik Bappebti / Kementerian Perdagangan RI.',
  },
  phishtank: {
    commercialAllowed: true,
    licenseNote: 'PhishTank (Cisco Talos) mengizinkan penggunaan komersial gratis as-is dengan atribusi.',
  },
  cert_pl_phishing: {
    commercialAllowed: true,
    licenseNote: 'CERT Polska (NASK) Warning List mengizinkan penggunaan gratis termasuk komersial as-is dengan atribusi.',
  },
  openphish: {
    commercialAllowed: false,
    licenseNote: 'OpenPhish Community Feed khusus non-komersial; dinonaktifkan pada produksi komersial.',
  },
  urlhaus_abuse_ch: {
    commercialAllowed: false,
    licenseNote: 'URLhaus (abuse.ch / Spamhaus) memiliki pembatasan lisensi komersial; dinonaktifkan pada produksi komersial.',
  },
  threatfox_abuse_ch: {
    commercialAllowed: false,
    licenseNote: 'ThreatFox (abuse.ch / Spamhaus) memiliki pembatasan lisensi komersial; dinonaktifkan pada produksi komersial.',
  },
  hagezi_tif: {
    commercialAllowed: false,
    licenseNote: 'Agregator komunitas berisiko memuat upstream OpenPhish/URLhaus; dinonaktifkan pada produksi komersial.',
  },
  phishing_army: {
    commercialAllowed: false,
    licenseNote: 'Agregator komunitas memuat daftar upstream non-komersial; dinonaktifkan pada produksi komersial.',
  },
  phishing_database: {
    commercialAllowed: false,
    licenseNote: 'Agregator komunitas berisiko memuat upstream non-komersial; dinonaktifkan pada produksi komersial.',
  },
  crypto_scam_domains: {
    commercialAllowed: false,
    licenseNote: 'Agregator komunitas berisiko lisensi/provenansi komersial; dinonaktifkan pada produksi komersial.',
  },
});
const COMMERCIAL_SAFE_SOURCES = Object.freeze(
  Object.entries(FEED_LICENSE_REGISTRY)
    .filter(([, meta]) => meta.commercialAllowed)
    .map(([name]) => name)
);
const NON_COMMERCIAL_SOURCES = Object.freeze(
  Object.entries(FEED_LICENSE_REGISTRY)
    .filter(([, meta]) => !meta.commercialAllowed)
    .map(([name]) => name)
);
const STRICT_DOMAIN_REGEX = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*$/;
const ID_PRIORITY_DOMAIN_REGEX = /\.(?:id|my\.id|biz\.id|co\.id|web\.id|or\.id)$|(?:bca|bri|bni|mandiri|bsi|dana|gopay|ovo|shopee|linkaja|tokopedia|lazada|ojk|pajak|bpjs|pln|telkomsel|indosat|jne|jnt|bank|klaim|hadiah|undian|verifikasi|bantuan|cair|pinjam)/i;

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
 * Parse ThreatFox (CSV/JSON) OR Malware-Filter phishing domain list (`threatfox_abuse_ch`).
 */
function parseThreatFoxPayload(rawText, { maxItems = 5000 } = {}) {
  const text = String(rawText || '').trim();
  if (!text) return { fetched: 0, records: [] };

  const records = [];
  let fetched = 0;
  const seen = new Set();

  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      const entries = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.data)
          ? parsed.data
          : Object.values(parsed || {}).flat();

      for (const item of entries) {
        if (!item || typeof item !== 'object') continue;
        const ioc = String(item.ioc || item.ioc_value || item.url || item.domain || '').trim();
        const iocType = String(item.ioc_type || '').toLowerCase();
        if (!ioc || (iocType && !['url', 'domain', 'ip:port'].includes(iocType))) continue;
        fetched++;
        if (records.length >= maxItems) continue;
        try {
          const norm = EntityNormalizer.normalizeUrlOrDomain(ioc);
          if (seen.has(norm.lookupHash)) continue;
          seen.add(norm.lookupHash);
          records.push({
            entityType: 'URL_DOMAIN',
            lookupHash: norm.lookupHash,
            maskedDisplay: norm.maskedDisplay,
            riskScore: 78,
            primaryCategory: /\.apk\b/i.test(ioc) ? 'phishing_apk' : 'malware_url',
            sourceType: 'threat_feed',
            sourceName: 'threatfox_abuse_ch',
            normalizedDomain: norm.domain,
            externalRef: String(item.reference || 'https://threatfox.abuse.ch/').slice(0, 255),
            lastSeenAt: String(item.first_seen_utc || item.first_seen || new Date().toISOString()),
          });
        } catch {
          // Skip malformed IOC
        }
      }
      return { fetched, records };
    } catch {
      // Fallback to line parser
    }
  }

  const lines = text.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;

    let candidate = null;
    let category = 'phishing_url';
    let externalRef = 'https://curbengh.github.io/malware-filter/';
    let seenAt = null;

    if (line.includes(',') && (line.startsWith('"') || /^\d{4}-\d{2}-\d{2}/.test(line))) {
      // ThreatFox CSV: first_seen_utc,ioc_id,ioc_value,ioc_type,threat_type,fk_malware,malware_alias,malware_printable,last_seen_utc,confidence_level,reference,tags,anonymous,reporter
      const cols = parseCsvLine(line);
      if (cols.length < 4 || cols[0] === 'first_seen_utc') continue;
      const iocType = (cols[3] || '').trim().toLowerCase();
      if (iocType && !['url', 'domain'].includes(iocType)) continue;
      candidate = (cols[2] || '').trim();
      category = /\.apk\b/i.test(candidate) ? 'phishing_apk' : 'malware_url';
      externalRef = (cols[10] || '').trim() || 'https://threatfox.abuse.ch/';
      seenAt = (cols[8] || cols[0] || '').trim() || null;
    } else {
      candidate = line.replace(/^\|\|/, '').replace(/\^.*$/, '').trim();
    }

    if (!candidate || candidate.includes(' ')) continue;
    fetched++;
    if (records.length >= maxItems) continue;

    try {
      const norm = EntityNormalizer.normalizeUrlOrDomain(candidate);
      if (seen.has(norm.lookupHash)) continue;
      seen.add(norm.lookupHash);
      records.push({
        entityType: 'URL_DOMAIN',
        lookupHash: norm.lookupHash,
        maskedDisplay: norm.maskedDisplay,
        riskScore: category === 'malware_url' ? 78 : 74,
        primaryCategory: category,
        sourceType: 'threat_feed',
        sourceName: 'threatfox_abuse_ch',
        normalizedDomain: norm.domain,
        externalRef: externalRef.slice(0, 255),
        lastSeenAt: seenAt || new Date().toISOString(),
      });
    } catch {
      // Skip invalid domain/URL
    }
  }

  return { fetched, records };
}

/**
 * Parse Phishing.Database active domains/links plain text feed.
 */
function parsePhishingDatabaseText(rawText, { maxItems = 8000 } = {}) {
  const lines = String(rawText || '').split(/\r?\n/);
  const records = [];
  const seen = new Set();
  let fetched = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;
    fetched++;
    if (records.length >= maxItems) continue;

    try {
      const norm = EntityNormalizer.normalizeUrlOrDomain(line);
      if (seen.has(norm.lookupHash)) continue;
      seen.add(norm.lookupHash);
      records.push({
        entityType: 'URL_DOMAIN',
        lookupHash: norm.lookupHash,
        maskedDisplay: norm.maskedDisplay,
        riskScore: 74,
        primaryCategory: /\.apk\b/i.test(line) ? 'phishing_apk' : 'phishing_url',
        sourceType: 'threat_feed',
        sourceName: 'phishing_database',
        normalizedDomain: norm.domain,
        externalRef: 'https://github.com/Phishing-Database/Phishing.Database',
        lastSeenAt: new Date().toISOString(),
      });
    } catch {
      // Skip malformed entry
    }
  }

  return { fetched, records };
}

/**
 * Parse Web3 / Crypto Scam Domain Blocklists (MetaMask eth-phishing-detect JSON, ScamSniffer array JSON, or text).
 */
function parseCryptoScamDomains(rawText, { maxItems = 8000 } = {}) {
  const text = String(rawText || '').trim();
  if (!text) return { fetched: 0, records: [] };

  let candidates = [];
  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        candidates = parsed;
      } else if (parsed && Array.isArray(parsed.blacklist)) {
        candidates = parsed.blacklist;
      } else if (parsed && Array.isArray(parsed.domains)) {
        candidates = parsed.domains;
      }
    } catch {
      return { fetched: 0, records: [] };
    }
  } else {
    candidates = text.split(/\r?\n/);
  }

  const records = [];
  const seen = new Set();
  let fetched = 0;

  for (const rawEntry of candidates) {
    const line = String(rawEntry || '').trim();
    if (!line || line.startsWith('#')) continue;
    fetched++;
    if (records.length >= maxItems) continue;

    try {
      const norm = EntityNormalizer.normalizeUrlOrDomain(line);
      if (seen.has(norm.lookupHash)) continue;
      seen.add(norm.lookupHash);
      records.push({
        entityType: 'URL_DOMAIN',
        lookupHash: norm.lookupHash,
        maskedDisplay: norm.maskedDisplay,
        riskScore: 74,
        primaryCategory: 'phishing_url',
        sourceType: 'threat_feed',
        sourceName: 'crypto_scam_domains',
        normalizedDomain: norm.domain,
        externalRef: 'https://github.com/MetaMask/eth-phishing-detect',
        lastSeenAt: new Date().toISOString(),
      });
    } catch {
      // Ignore malformed domain
    }
  }

  return { fetched, records };
}

/**
 * Parse OJK Satgas PASTI items from JSON, CSV, or line-delimited text (e.g. extracted PDF).
 */
function parseOjkSatgasItems(items, { defaultCategory = 'pinjol_ilegal', defaultRelease = 'OJK Satgas PASTI', sourceName = 'ojk_satgas_pasti' } = {}) {
  const allowedCategories = new Set(['pinjol_ilegal', 'investasi_ilegal', 'gadai_ilegal', 'pbk_ilegal']);
  const records = [];
  let fetched = 0;

  for (const item of items) {
    if (!item) continue;
    const rawName = typeof item === 'string' ? item : item.name || item.entity || item.entitas;
    if (!rawName && !item.urls?.length) continue;
    fetched++;

    const rawCat = String(typeof item === 'object' ? item.category || defaultCategory : defaultCategory)
      .trim()
      .toLowerCase();
    const category = allowedCategories.has(rawCat) ? rawCat : defaultCategory;
    const sourceRef =
      typeof item === 'object' && (item.source_reference || item.sourceRef)
        ? String(item.source_reference || item.sourceRef).trim()
        : `${defaultRelease} (${category})`;
    const releasePeriod =
      typeof item === 'object' && item.releasePeriod ? String(item.releasePeriod).trim() : null;
    const fullRef = releasePeriod && !sourceRef.startsWith('https://') && !sourceRef.includes(releasePeriod)
      ? `${sourceRef} [${releasePeriod}]`
      : sourceRef;

    const allNames = [
      ...(rawName ? [String(rawName).trim()] : []),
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
          sourceName,
          normalizedName: norm.normalizedName,
          externalRef: fullRef,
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
        const normUrl = evidenceUrl(String(u));
        if (!normUrl) continue;
        records.push({
          entityType: 'URL_DOMAIN',
          lookupHash: normUrl.lookupHash,
          maskedDisplay: normUrl.maskedDisplay,
          riskScore: 80,
          primaryCategory: category,
          sourceType: 'regulatory_list',
          sourceName,
          normalizedName: null,
          normalizedDomain: normUrl.path ? null : normUrl.domain,
          externalRef: fullRef,
          lastSeenAt: new Date().toISOString(),
        });
      } catch {
        // Ignore invalid domain
      }
    }
  }

  return { fetched, records: [...new Map(records.map((record) => [record.lookupHash, record])).values()] };
}

function loadOjkItemsFromFile(filePath, { defaultCategory = 'pinjol_ilegal', attachmentUrls = false, sourceReference } = {}) {
  const raw = extractAttachment(filePath);
  const ext = path.extname(filePath).toLowerCase();
  if (attachmentUrls || ext === '.pdf') {
    return parseAttachmentUrls(raw, { category: defaultCategory, source_reference: sourceReference });
  }

  if (ext === '.json') {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
    if (Array.isArray(parsed.items)) return [...parsed.items, ...(parsed.url_indicators || [])];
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

function parseHageziDomains(raw, { maxItems = HAGEZI_CAP } = {}) {
  const limit = Math.min(maxItems, HAGEZI_CAP);
  const records = new Map();
  let fetched = 0;
  const now = new Date().toISOString();
  for (const line of raw.split(/\r?\n/)) {
    const domain = line.trim().toLowerCase();
    if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*$/.test(domain) || domain.length > 253) continue;
    fetched++;
    if (records.size >= limit || records.has(domain)) continue;
    const norm = EntityNormalizer.normalizeUrlOrDomain(domain);
    records.set(domain, { entityType: 'URL_DOMAIN', lookupHash: norm.lookupHash, maskedDisplay: domain,
      normalizedDomain: domain, sourceName: 'hagezi_tif', sourceType: 'threat_feed', riskScore: 70,
      primaryCategory: 'threat_domain', externalRef: HAGEZI_URL, lastSeenAt: now });
  }
  return { fetched, records: [...records.values()] };
}

function parseDomainBlocklist(rawText, { maxItems, cap, sourceName, riskScore, externalRef, reverseTail = false }) {
  const limit = Math.min(Math.max(1, Number(maxItems) || cap), cap);
  const priority = new Map();
  const standard = [];
  const seen = new Set();
  let fetched = 0;
  const now = new Date().toISOString();

  for (const rawLine of String(rawText || '').split(/\r?\n/)) {
    const line = rawLine.trim().toLowerCase();
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;
    const domain = line.replace(/^\|\|/, '').replace(/\^.*$/, '').trim();
    if (!STRICT_DOMAIN_REGEX.test(domain) || domain.length > 253) continue;
    fetched++;
    if (seen.has(domain)) continue;
    seen.add(domain);

    if (ID_PRIORITY_DOMAIN_REGEX.test(domain)) {
      if (priority.size < limit) priority.set(domain, true);
    } else {
      standard.push(domain);
    }
  }

  const remaining = Math.max(0, limit - priority.size);
  const tailSlice = remaining > 0
    ? (reverseTail ? standard.slice(-remaining).reverse() : standard.slice(0, remaining))
    : [];
  const selected = [...priority.keys(), ...tailSlice];
  const records = [];
  for (const domain of selected) {
    try {
      const norm = EntityNormalizer.normalizeUrlOrDomain(domain);
      records.push({
        entityType: 'URL_DOMAIN',
        lookupHash: norm.lookupHash,
        maskedDisplay: domain,
        normalizedDomain: domain,
        sourceName,
        sourceType: 'threat_feed',
        riskScore,
        primaryCategory: 'phishing_url',
        externalRef,
        lastSeenAt: now,
      });
    } catch {
      // Skip malformed entry cleanly
    }
  }
  return { fetched, records };
}

function parseCertPlDomains(rawText, { maxItems = CERT_PL_CAP, feedUrl = CERT_PL_URL } = {}) {
  return parseDomainBlocklist(rawText, {
    maxItems,
    cap: CERT_PL_CAP,
    sourceName: 'cert_pl_phishing',
    riskScore: 76,
    externalRef: feedUrl,
    reverseTail: false,
  });
}

function parsePhishingArmyDomains(rawText, { maxItems = PHISHING_ARMY_CAP, feedUrl = PHISHING_ARMY_URLS[0] } = {}) {
  return parseDomainBlocklist(rawText, {
    maxItems,
    cap: PHISHING_ARMY_CAP,
    sourceName: 'phishing_army',
    riskScore: 74,
    externalRef: feedUrl,
    reverseTail: true,
  });
}

class ThreatFeedSyncService {
  static async syncV18Source(source, fetchImpl, maxItems) {
    const startedAt = new Date().toISOString();
    const start = Date.now();
    const labels = { bappebti_illegal: 'Bappebti / Kemendag', hagezi_tif: 'HaGeZi TIF Mini' };
    const feedUrl = source === 'hagezi_tif' ? HAGEZI_URL : require('../seeds/bappebti_illegal.json').source_reference;
    const summary = { source, sourceLabel: labels[source], feedUrl, status: 'SUCCESS', recordsFetched: 0,
      recordsIngested: 0, recordsUpdated: 0, recordsSkipped: 0, startedAt };
    try {
      const parsed = source === 'hagezi_tif'
        ? parseHageziDomains(await fetchFeedPayload(feedUrl, { fetchImpl }), { maxItems })
        : parseOjkSatgasItems(require('../seeds/bappebti_illegal.json').items, { sourceName: source, defaultCategory: 'pbk_ilegal' });
      if (!parsed.records.length) throw new Error('Tidak ada indikator valid');
      const result = await threatIntelRepo.upsertThreatEntitiesBatch(parsed.records);
      if (source === 'hagezi_tif') await threatIntelRepo.pruneSourceExcess(source, HAGEZI_CAP);
      Object.assign(summary, { recordsFetched: parsed.fetched, recordsIngested: result.ingested,
        recordsUpdated: result.updated, recordsSkipped: result.skipped + Math.max(0, parsed.fetched - parsed.records.length) });
    } catch (error) {
      summary.status = 'SKIPPED';
      summary.errorMessage = error.message;
    }
    summary.durationMs = Date.now() - start;
    await threatIntelRepo.recordSyncRun({ ...summary, sourceName: source });
    return summary;
  }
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

  static async syncThreatFox({ fetchImpl = global.fetch, maxItems } = {}) {
    const startedAt = new Date().toISOString();
    const startMs = Date.now();
    const limit = maxItems || parsePositiveInt(process.env.THREATFOX_MAX_ITEMS, 5000);
    const authKey = (process.env.THREATFOX_AUTH_KEY || '').trim();

    const candidateUrls = [];
    if (process.env.THREATFOX_FEED_URL?.trim()) {
      candidateUrls.push(process.env.THREATFOX_FEED_URL.trim());
    }
    if (authKey) {
      candidateUrls.push('https://threatfox.abuse.ch/export/csv/urls/recent/');
    }
    candidateUrls.push(
      'https://curbengh.github.io/malware-filter/phishing-filter-domains.txt',
      'https://malware-filter.gitlab.io/malware-filter/phishing-filter-domains.txt'
    );

    let lastErr = null;
    let activeUrl = null;
    let payloadText = null;

    for (const url of candidateUrls) {
      try {
        const headers = authKey && url.includes('abuse.ch') ? { 'Auth-Key': authKey } : {};
        const text = await fetchFeedPayload(url, { fetchImpl, headers });
        const parsed = parseThreatFoxPayload(text, { maxItems: limit });
        if (parsed.records.length > 0) {
          payloadText = text;
          activeUrl = url;
          break;
        }
        lastErr = new Error(`Empty ThreatFox/mirror payload from ${url}`);
      } catch (err) {
        lastErr = err;
      }
    }

    if (!payloadText) {
      const finishedAt = new Date().toISOString();
      const summary = {
        source: 'threatfox_abuse_ch',
        label: 'ThreatFox / Malware-Filter',
        status: 'SKIPPED',
        feedUrl: candidateUrls[0],
        recordsFetched: 0,
        recordsIngested: 0,
        recordsUpdated: 0,
        recordsSkipped: 0,
        durationMs: Date.now() - startMs,
        errorMessage: lastErr?.message || 'ThreatFox feed unavailable',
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

    const { fetched, records } = parseThreatFoxPayload(payloadText, { maxItems: limit });
    const { ingested, updated, skipped } = await threatIntelRepo.upsertThreatEntitiesBatch(records);
    await threatIntelRepo.pruneSourceExcess('threatfox_abuse_ch', limit);

    const finishedAt = new Date().toISOString();
    const summary = {
      source: 'threatfox_abuse_ch',
      label: 'ThreatFox / Malware-Filter',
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

  static async syncPhishingDatabase({ fetchImpl = global.fetch, maxItems } = {}) {
    const startedAt = new Date().toISOString();
    const startMs = Date.now();
    const limit = maxItems || parsePositiveInt(process.env.PHISHING_DB_MAX_ITEMS, 8000);

    const candidateUrls = [
      ...(process.env.PHISHING_DB_FEED_URL?.trim() ? [process.env.PHISHING_DB_FEED_URL.trim()] : []),
      'https://raw.githubusercontent.com/Phishing-Database/Phishing.Database/master/phishing-domains-ACTIVE.txt',
      'https://raw.githubusercontent.com/Phishing-Database/Phishing.Database/master/phishing-domains-NEW-today.txt',
    ];

    let lastErr = null;
    let activeUrl = null;
    let parsedResult = null;

    for (const url of candidateUrls) {
      try {
        const text = await fetchFeedPayload(url, { fetchImpl, timeoutMs: 35_000 });
        const parsed = parsePhishingDatabaseText(text, { maxItems: limit });
        if (parsed.records.length > 0) {
          parsedResult = parsed;
          activeUrl = url;
          break;
        }
        lastErr = new Error(`Empty Phishing.Database payload from ${url}`);
      } catch (err) {
        lastErr = err;
      }
    }

    if (!parsedResult) {
      const finishedAt = new Date().toISOString();
      const summary = {
        source: 'phishing_database',
        label: 'Phishing.Database Active',
        status: 'SKIPPED',
        feedUrl: candidateUrls[0],
        recordsFetched: 0,
        recordsIngested: 0,
        recordsUpdated: 0,
        recordsSkipped: 0,
        durationMs: Date.now() - startMs,
        errorMessage: lastErr?.message || 'Phishing.Database feed unavailable',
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

    const { fetched, records } = parsedResult;
    const { ingested, updated, skipped } = await threatIntelRepo.upsertThreatEntitiesBatch(records);
    await threatIntelRepo.pruneSourceExcess('phishing_database', limit);

    const finishedAt = new Date().toISOString();
    const summary = {
      source: 'phishing_database',
      label: 'Phishing.Database Active',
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

  static async syncCryptoScamDomains({ fetchImpl = global.fetch, maxItems } = {}) {
    const startedAt = new Date().toISOString();
    const startMs = Date.now();
    const limit = maxItems || parsePositiveInt(process.env.CRYPTO_SCAM_MAX_ITEMS, 8000);

    const candidateUrls = [
      ...(process.env.CRYPTO_SCAM_FEED_URL?.trim() ? [process.env.CRYPTO_SCAM_FEED_URL.trim()] : []),
      'https://raw.githubusercontent.com/MetaMask/eth-phishing-detect/main/src/config.json',
      'https://raw.githubusercontent.com/scamsniffer/scam-database/main/blacklist/domains.json',
    ];

    let lastErr = null;
    let activeUrl = null;
    let parsedResult = null;

    for (const url of candidateUrls) {
      try {
        const text = await fetchFeedPayload(url, { fetchImpl, timeoutMs: 35_000 });
        const parsed = parseCryptoScamDomains(text, { maxItems: limit });
        if (parsed.records.length > 0) {
          parsedResult = parsed;
          activeUrl = url;
          break;
        }
        lastErr = new Error(`Empty crypto scam blocklist payload from ${url}`);
      } catch (err) {
        lastErr = err;
      }
    }

    if (!parsedResult) {
      const finishedAt = new Date().toISOString();
      const summary = {
        source: 'crypto_scam_domains',
        label: 'Crypto & Web3 Scam Blocklist',
        status: 'SKIPPED',
        feedUrl: candidateUrls[0],
        recordsFetched: 0,
        recordsIngested: 0,
        recordsUpdated: 0,
        recordsSkipped: 0,
        durationMs: Date.now() - startMs,
        errorMessage: lastErr?.message || 'Crypto scam blocklist unavailable',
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

    const { fetched, records } = parsedResult;
    const { ingested, updated, skipped } = await threatIntelRepo.upsertThreatEntitiesBatch(records);
    await threatIntelRepo.pruneSourceExcess('crypto_scam_domains', limit);

    const finishedAt = new Date().toISOString();
    const summary = {
      source: 'crypto_scam_domains',
      label: 'Crypto & Web3 Scam Blocklist',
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

  static async syncCertPl({ fetchImpl = global.fetch, maxItems } = {}) {
    const startedAt = new Date().toISOString();
    const startMs = Date.now();
    const limit = Math.min(maxItems || parsePositiveInt(process.env.CERT_PL_MAX_ITEMS, CERT_PL_CAP), CERT_PL_CAP);
    const feedUrl = process.env.CERT_PL_FEED_URL?.trim() || CERT_PL_URL;

    let payloadText = null;
    let errorMessage = null;
    try {
      payloadText = await fetchFeedPayload(feedUrl, { fetchImpl, timeoutMs: 30_000 });
    } catch (err) {
      errorMessage = err?.message || 'CERT.PL Warning List unavailable';
    }

    const parsed = payloadText ? parseCertPlDomains(payloadText, { maxItems: limit, feedUrl }) : null;
    if (!parsed || parsed.records.length === 0) {
      const finishedAt = new Date().toISOString();
      const summary = {
        source: 'cert_pl_phishing',
        label: 'CERT.PL Warning List',
        status: 'SKIPPED',
        feedUrl,
        recordsFetched: parsed?.fetched || 0,
        recordsIngested: 0,
        recordsUpdated: 0,
        recordsSkipped: 0,
        durationMs: Date.now() - startMs,
        errorMessage: errorMessage || 'Empty CERT.PL Warning List payload',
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

    const { ingested, updated, skipped } = await threatIntelRepo.upsertThreatEntitiesBatch(parsed.records);
    await threatIntelRepo.pruneSourceExcess('cert_pl_phishing', limit);

    const finishedAt = new Date().toISOString();
    const summary = {
      source: 'cert_pl_phishing',
      label: 'CERT.PL Warning List',
      status: 'SUCCESS',
      feedUrl,
      recordsFetched: parsed.fetched,
      recordsIngested: ingested,
      recordsUpdated: updated,
      recordsSkipped: skipped + Math.max(0, parsed.fetched - parsed.records.length),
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

  static async syncPhishingArmy({ fetchImpl = global.fetch, maxItems } = {}) {
    const startedAt = new Date().toISOString();
    const startMs = Date.now();
    const limit = Math.min(maxItems || parsePositiveInt(process.env.PHISHING_ARMY_MAX_ITEMS, PHISHING_ARMY_CAP), PHISHING_ARMY_CAP);
    const candidateUrls = [
      ...(process.env.PHISHING_ARMY_FEED_URL?.trim() ? [process.env.PHISHING_ARMY_FEED_URL.trim()] : []),
      ...PHISHING_ARMY_URLS,
    ];

    let lastErr = null;
    let activeUrl = null;
    let parsedResult = null;
    for (const url of candidateUrls) {
      try {
        const text = await fetchFeedPayload(url, { fetchImpl, timeoutMs: 30_000 });
        const parsed = parsePhishingArmyDomains(text, { maxItems: limit, feedUrl: url });
        if (parsed.records.length > 0) {
          parsedResult = parsed;
          activeUrl = url;
          break;
        }
        lastErr = new Error(`Empty Phishing Army payload from ${url}`);
      } catch (err) {
        lastErr = err;
      }
    }

    if (!parsedResult) {
      const finishedAt = new Date().toISOString();
      const summary = {
        source: 'phishing_army',
        label: 'Phishing Army',
        status: 'SKIPPED',
        feedUrl: candidateUrls[0],
        recordsFetched: 0,
        recordsIngested: 0,
        recordsUpdated: 0,
        recordsSkipped: 0,
        durationMs: Date.now() - startMs,
        errorMessage: lastErr?.message || 'Phishing Army feed unavailable',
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

    const { ingested, updated, skipped } = await threatIntelRepo.upsertThreatEntitiesBatch(parsedResult.records);
    await threatIntelRepo.pruneSourceExcess('phishing_army', limit);

    const finishedAt = new Date().toISOString();
    const summary = {
      source: 'phishing_army',
      label: 'Phishing Army',
      status: 'SUCCESS',
      feedUrl: activeUrl,
      recordsFetched: parsedResult.fetched,
      recordsIngested: ingested,
      recordsUpdated: updated,
      recordsSkipped: skipped + Math.max(0, parsedResult.fetched - parsedResult.records.length),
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
   * Run commercial-safe threat-intel feeds sequentially (keeps peak memory low on 2 GB VPS).
   * Non-commercial sources (`commercialAllowed: false`) are blocked unless explicitly opted in
   * via `allowNonCommercial: true` or `ALLOW_NONCOMMERCIAL_FEEDS=true` in non-commercial research.
   */
  static async syncAllFeeds({
    sources = [...COMMERCIAL_SAFE_SOURCES],
    fetchImpl = global.fetch,
    ojkFilePath = null,
    limits = {},
    seedWhitelist = sources.includes('ojk_satgas_pasti'),
    allowNonCommercial = process.env.ALLOW_NONCOMMERCIAL_FEEDS === 'true',
  } = {}) {
    const startedAt = new Date().toISOString();
    const results = [];
    if (seedWhitelist) await verifiedService.seed();

    for (const src of sources) {
      const licenseMeta = FEED_LICENSE_REGISTRY[src];
      if (licenseMeta && !licenseMeta.commercialAllowed && !allowNonCommercial) {
        results.push({
          source: src,
          label: src,
          status: 'SKIPPED_LICENSE',
          feedUrl: null,
          recordsFetched: 0,
          recordsIngested: 0,
          recordsUpdated: 0,
          recordsSkipped: 0,
          durationMs: 0,
          errorMessage: licenseMeta.licenseNote,
        });
        continue;
      }

      if (src === 'ojk_satgas_pasti') {
        results.push(await ThreatFeedSyncService.syncOjkSatgasPasti({ filePath: ojkFilePath }));
      } else if (src === 'bappebti_illegal' || src === 'hagezi_tif') {
        results.push(await ThreatFeedSyncService.syncV18Source(src, fetchImpl, limits.hagezi));
      } else if (src === 'openphish') {
        results.push(await ThreatFeedSyncService.syncOpenPhish({ fetchImpl, maxItems: limits.openphish }));
      } else if (src === 'urlhaus_abuse_ch') {
        results.push(await ThreatFeedSyncService.syncUrlhaus({ fetchImpl, maxItems: limits.urlhaus }));
      } else if (src === 'phishtank') {
        results.push(await ThreatFeedSyncService.syncPhishTank({ fetchImpl, maxItems: limits.phishtank }));
      } else if (src === 'threatfox_abuse_ch') {
        results.push(await ThreatFeedSyncService.syncThreatFox({ fetchImpl, maxItems: limits.threatfox }));
      } else if (src === 'phishing_database') {
        results.push(await ThreatFeedSyncService.syncPhishingDatabase({ fetchImpl, maxItems: limits.phishingDb }));
      } else if (src === 'crypto_scam_domains') {
        results.push(await ThreatFeedSyncService.syncCryptoScamDomains({ fetchImpl, maxItems: limits.cryptoScam }));
      } else if (src === 'cert_pl_phishing') {
        results.push(await ThreatFeedSyncService.syncCertPl({ fetchImpl, maxItems: limits.certPl }));
      } else if (src === 'phishing_army') {
        results.push(await ThreatFeedSyncService.syncPhishingArmy({ fetchImpl, maxItems: limits.phishingArmy }));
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

ThreatFeedSyncService.FEED_LICENSE_REGISTRY = FEED_LICENSE_REGISTRY;
ThreatFeedSyncService.COMMERCIAL_SAFE_SOURCES = COMMERCIAL_SAFE_SOURCES;
ThreatFeedSyncService.NON_COMMERCIAL_SOURCES = NON_COMMERCIAL_SOURCES;

ThreatFeedSyncService.parseCsvLine = parseCsvLine;
ThreatFeedSyncService.parseUrlhausText = parseUrlhausText;
ThreatFeedSyncService.parseOpenPhishText = parseOpenPhishText;
ThreatFeedSyncService.parsePhishTankCsv = parsePhishTankCsv;
ThreatFeedSyncService.parseThreatFoxPayload = parseThreatFoxPayload;
ThreatFeedSyncService.parsePhishingDatabaseText = parsePhishingDatabaseText;
ThreatFeedSyncService.parseCryptoScamDomains = parseCryptoScamDomains;
ThreatFeedSyncService.parseOjkSatgasItems = parseOjkSatgasItems;
ThreatFeedSyncService.parseHageziDomains = parseHageziDomains;
ThreatFeedSyncService.parseCertPlDomains = parseCertPlDomains;
ThreatFeedSyncService.parsePhishingArmyDomains = parsePhishingArmyDomains;
ThreatFeedSyncService.loadOjkItemsFromFile = loadOjkItemsFromFile;

module.exports = ThreatFeedSyncService;
