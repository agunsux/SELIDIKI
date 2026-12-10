'use strict';

const { createHash } = require('node:crypto');
const { domainToUnicode } = require('node:url');
const { verifiedEntityRepo } = require('../repositories');
const { ValidationError } = require('../utils/errors');
const { bankLookupFields, bankAliases } = require('../utils/bankDirectory');

const categories = ['pindar_ojk', 'crypto_ojk', 'bank_id'];
const notice = 'Tercantum pada snapshot resmi regulator. Status dapat berubah; periksa kembali melalui regulator dan cocokkan domain sebelum memberikan data atau bertransaksi.';
const sourceSeeds = () => [
  require('../seeds/ojk_legal_pindar.json'),
  require('../seeds/ojk_legal_crypto.json'),
  require('../seeds/indonesia_banks.json'),
];
const normalize = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const hostname = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
let cached;

function publicRecord({ official_domains_json, aliases_json, normalized_name, created_at, updated_at, ...row }) {
  return { ...row, ...bankLookupFields(row.bank_bic), official_domains: JSON.parse(official_domains_json),
    aliases: [...new Set([...JSON.parse(aliases_json), ...bankAliases(row.bank_bic)])] };
}

function matchesHost(host, root) {
  return host === root || host.endsWith(`.${root}`);
}

function snapshotRows(seeds) {
  const ids = new Set();
  const now = new Date().toISOString();
  return seeds.flatMap((seed, i) => {
    const category = categories[i];
    const source = new URL(seed.source_reference);
    if (source.protocol !== 'https:' || !['ojk.go.id', 'www.ojk.go.id', 'www.bi.go.id', 'bi.go.id'].includes(source.hostname) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(seed.verified_as_of) || seed.category !== category || !seed.items.length) {
      throw new Error(`Invalid regulatory snapshot: ${category}`);
    }
    return seed.items.map((item) => {
      const normalizedName = normalize(item.name);
      const slug = `${category.replaceAll('_', '-')}-${normalizedName.replaceAll(' ', '-')}`;
      const domains = [...new Set(item.official_domains || [])];
      if (!normalizedName || !item.legal_entity_name || !item.entity_type || ids.has(slug) ||
          domains.some((domain) => !hostname.test(domain))) throw new Error(`Invalid or duplicate verified entity: ${slug}`);
      ids.add(slug);
      return {
        id: slug, slug, name: item.name, normalized_name: normalizedName, legal_entity_name: item.legal_entity_name,
        category, regulator: category === 'bank_id' ? 'BI/OJK' : 'OJK', license_number: item.license_number || null,
        entity_type: item.entity_type, bank_code: item.bank_code || null, bank_abbreviation: item.bank_abbreviation || null,
        bank_bic: item.bank_bic || null,
        official_domains_json: JSON.stringify(domains), aliases_json: JSON.stringify(item.aliases || []),
        verified_as_of: seed.verified_as_of, source_reference: seed.source_reference, created_at: now, updated_at: now,
      };
    });
  });
}

async function catalog() {
  if (cached && cached.until > Date.now()) return cached.data;
  const data = (await verifiedEntityRepo.list()).map(publicRecord);
  cached = { data, until: Date.now() + 60_000 };
  return data;
}

module.exports = {
  categories,
  notice,
  async seed() {
    const rows = snapshotRows(sourceSeeds());
    await verifiedEntityRepo.seedSnapshot(rows);
    cached = null;
    return rows.length;
  },
  clearCache() { cached = null; },
  async list({ category, q = '', limit, offset } = {}) {
    if (category !== undefined && !categories.includes(category)) throw new ValidationError('Kategori direktori tidak valid', 'INVALID_CATEGORY');
    const take = Math.min(Math.max(Number.parseInt(limit, 10) || 200, 1), 250);
    const skip = Math.max(Number.parseInt(offset, 10) || 0, 0);
    const query = normalize(String(q).slice(0, 120));
    const rows = (await catalog()).filter((row) => (!category || row.category === category) &&
      (!query || normalize([row.name, row.legal_entity_name, row.license_number, row.bank_code, row.bank_abbreviation, row.bank_bic, row.lookup_code, row.short_name,
        ...row.aliases, ...row.official_domains].join(' ')).includes(query)));
    return { scope: 'regulatory_whitelist', notice, total: rows.length, limit: take, offset: skip, items: rows.slice(skip, skip + take) };
  },
  async metadata() {
    const rows = await catalog();
    const counts = Object.fromEntries(categories.map((category) => [category, 0]));
    const snapshots = {};
    for (const row of rows) {
      counts[row.category]++;
      snapshots[row.category] = row.verified_as_of;
    }
    return { counts, snapshots, version: createHash('sha256').update(JSON.stringify(rows)).digest('hex').slice(0, 16) };
  },
  async findName(raw) {
    const value = normalize(raw);
    if (!value) return null;
    const rows = (await catalog()).filter((row) => [row.name, row.legal_entity_name, row.bank_abbreviation, ...row.aliases]
      .some((candidate) => normalize(candidate) === value));
    return rows.length === 1 ? rows[0] : null;
  },
  async inspectHost(host) {
    const rows = await catalog();
    const official = rows.flatMap((row) => row.official_domains.filter((domain) => matchesHost(host, domain))
      .map((domain) => ({ row, domain }))).sort((a, b) => b.domain.length - a.domain.length);
    if (official.length) return { official: official[0].row };
    const hostLabels = domainToUnicode(host).toLowerCase().split('.').slice(0, -1);
    const bait = /hadiah|bonus|cair|login|verifikasi|promo|bantuan|aktivasi|klaim|refund/;
    let best;
    for (const row of rows) {
      if (!row.official_domains.length) continue;
      for (const candidate of [row.name, row.bank_abbreviation, ...row.aliases]) {
        const alias = normalize(candidate).replaceAll(' ', '');
        if (alias.length < 3) continue;
        const match = hostLabels.some((label) => {
          const compact = label.replaceAll('-', '');
          return alias.length >= 5 ? compact.includes(alias) : compact.includes(alias) && bait.test(compact);
        });
        if (match && (!best || alias.length > best.length)) best = { row, length: alias.length };
      }
    }
    return best ? { impersonates: best.row } : {};
  },
};