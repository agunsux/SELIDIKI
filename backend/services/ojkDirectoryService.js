'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_OJK_SEED_PATH = path.resolve(__dirname, '../seeds/ojk_satgas_pasti.json');

const CATEGORY_LABELS = Object.freeze({
  pinjol_ilegal: 'Pinjol Ilegal',
  investasi_ilegal: 'Investasi Ilegal',
  gadai_ilegal: 'Gadai Ilegal',
});

function toSlug(raw) {
  return String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

let cachedCatalog = null;

function loadCatalog(seedPath = DEFAULT_OJK_SEED_PATH) {
  if (seedPath === DEFAULT_OJK_SEED_PATH && cachedCatalog) {
    return cachedCatalog;
  }

  const raw = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
  const items = Array.isArray(raw.items) ? raw.items : [];
  const seenSlugs = new Set();
  const normalized = [];

  for (const item of items) {
    if (!item || !item.name) continue;
    const baseSlug = toSlug(item.slug || item.name);
    if (!baseSlug) continue;
    let slug = baseSlug;
    let counter = 2;
    while (seenSlugs.has(slug)) {
      slug = `${baseSlug}-${counter++}`;
    }
    seenSlugs.add(slug);

    const category = CATEGORY_LABELS[item.category] ? item.category : 'pinjol_ilegal';
    normalized.push({
      slug,
      name: String(item.name).trim(),
      aliases: Array.isArray(item.aliases) ? item.aliases.map((a) => String(a).trim()).filter(Boolean) : [],
      category,
      category_label: CATEGORY_LABELS[category],
      authority: String(item.authority || 'OJK Satgas PASTI').trim(),
      status: String(item.status || 'Ilegal / Dihentikan OJK').trim(),
      risk_summary: String(
        item.risk_summary ||
          `Entitas ${String(item.name).trim()} tercantum dalam rilis resmi Satgas PASTI OJK sebagai layanan keuangan tidak berizin.`
      ).trim(),
      domains: Array.isArray(item.domains) ? item.domains.map((d) => String(d).trim()).filter(Boolean) : [],
      release_period: String(item.releasePeriod || item.release_period || '2024-2026').trim(),
      source_reference: String(item.source_reference || raw.referenceUrl || 'https://sipasti.ojk.go.id').trim(),
      source_note: String(item.sourceRef || raw.curatedRelease || 'OJK Satgas PASTI').trim(),
    });
  }

  const catalog = {
    authority: String(raw.authority || 'Satgas PASTI OJK').trim(),
    referenceUrl: String(raw.referenceUrl || 'https://sipasti.ojk.go.id').trim(),
    verificationChannels: String(raw.verificationChannels || 'Kontak OJK 157 | WhatsApp 081-157-157-157').trim(),
    curatedRelease: String(raw.curatedRelease || 'OJK Satgas PASTI 2024–2026').trim(),
    items: normalized,
  };

  if (seedPath === DEFAULT_OJK_SEED_PATH) {
    cachedCatalog = catalog;
  }
  return catalog;
}

class OjkDirectoryService {
  static clearCache() {
    cachedCatalog = null;
  }

  static listEntities({ category = '', q = '', limit = 200, offset = 0 } = {}, seedPath = DEFAULT_OJK_SEED_PATH) {
    const catalog = loadCatalog(seedPath);
    const cleanCat = String(category || '').trim().toLowerCase();
    const cleanQuery = String(q || '').trim().toLowerCase();
    const safeLimit = Math.min(Math.max(Number.parseInt(String(limit), 10) || 200, 1), 500);
    const safeOffset = Math.max(Number.parseInt(String(offset), 10) || 0, 0);

    const countsByCategory = {
      total: catalog.items.length,
      pinjol_ilegal: 0,
      investasi_ilegal: 0,
      gadai_ilegal: 0,
    };

    for (const item of catalog.items) {
      if (countsByCategory[item.category] !== undefined) {
        countsByCategory[item.category]++;
      }
    }

    const filtered = catalog.items.filter((item) => {
      if (cleanCat && CATEGORY_LABELS[cleanCat] && item.category !== cleanCat) {
        return false;
      }
      if (cleanQuery) {
        const haystacks = [item.name, item.slug, ...item.aliases, item.category_label]
          .join(' ')
          .toLowerCase();
        if (!haystacks.includes(cleanQuery)) return false;
      }
      return true;
    });

    return {
      authority: catalog.authority,
      referenceUrl: catalog.referenceUrl,
      verificationChannels: catalog.verificationChannels,
      curatedRelease: catalog.curatedRelease,
      total: filtered.length,
      countsByCategory,
      items: filtered.slice(safeOffset, safeOffset + safeLimit),
    };
  }

  static getEntityBySlug(rawSlug, seedPath = DEFAULT_OJK_SEED_PATH) {
    const slug = String(rawSlug || '').trim().toLowerCase();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 120) {
      return null;
    }

    const catalog = loadCatalog(seedPath);
    const entity = catalog.items.find((item) => item.slug === slug);
    if (!entity) return null;

    const sameCategory = catalog.items.filter((item) => item.category === entity.category);
    const currentIndex = sameCategory.findIndex((item) => item.slug === entity.slug);
    const related = [];
    for (let i = 1; i < sameCategory.length && related.length < 6; i += 1) {
      related.push(sameCategory[(currentIndex + i) % sameCategory.length]);
    }

    return {
      authority: catalog.authority,
      referenceUrl: catalog.referenceUrl,
      verificationChannels: catalog.verificationChannels,
      curatedRelease: catalog.curatedRelease,
      entity,
      related,
    };
  }
}

module.exports = OjkDirectoryService;
