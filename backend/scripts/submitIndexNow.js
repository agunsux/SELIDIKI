#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');

function loadEnv() {
  const repoRoot = path.resolve(__dirname, '../..');
  for (const p of [
    process.env.ENV_FILE ? path.resolve(process.env.ENV_FILE) : null,
    path.join(repoRoot, '.env.production'),
    path.join(repoRoot, '.env'),
  ].filter(Boolean)) {
    if (fs.existsSync(p)) {
      dotenv.config({ path: p, override: false });
      return p;
    }
  }
  return null;
}

loadEnv();

const { ensureSchema, blogRepo } = require('../repositories');
const OjkDirectoryService = require('../services/ojkDirectoryService');
const { submitIndexNow } = require('../utils/indexNow');
const knex = require('../db/knex');

const MODUS_SLUGS = [
  'file-apk-undangan-kurir-tilang',
  'pinjol-ilegal-teror-dc',
  'phishing-mobile-banking-tarif-transfer',
  'investasi-bodong-trading-crypto-scam',
  'penipuan-segitiga-jual-beli-rekening-mencurigakan',
  'lowongan-kerja-paruh-waktu-like-subscribe',
  'pengambilalihan-whatsapp-otp-call-forwarding',
  'social-engineering-mengaku-keluarga-polisi-pajak',
];

async function main() {
  const origin = (process.env.APP_BASE_URL || process.env.SELIDIKI_SITE_URL || 'https://selidiki.id')
    .trim()
    .replace(/\/+$/, '');

  await ensureSchema();

  const corePaths = [
    '/',
    '/check',
    '/pinjol-ilegal',
    '/pinjol-legal',
    '/modus',
    '/radar',
    '/metodologi',
    '/blog',
    '/lapor',
    '/sanggah',
    '/pricing',
    '/verify',
    '/developers',
    '/privacy',
    '/hapus-akun',
    '/syarat',
  ];

  const ojk = OjkDirectoryService.listEntities({ limit: 500 });
  const ojkPaths = ojk.items.map((item) => `/pinjol-ilegal/${item.slug}`);
  const modusPaths = MODUS_SLUGS.map((slug) => `/modus/${slug}`);
  const blogPosts = await blogRepo.sitemap(new Date().toISOString());
  const blogPaths = blogPosts.map((post) => `/blog/${post.slug}`);

  const urls = [...corePaths, ...modusPaths, ...ojkPaths, ...blogPaths].map((p) => `${origin}${p}`);
  const result = await submitIndexNow({ origin, urls });
  console.log('[SELIDIKI seo:indexnow]', JSON.stringify(result));
}

main()
  .catch((err) => {
    console.error('[SELIDIKI seo:indexnow] Error:', err?.message || err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.resolve(knex.destroy?.()).catch(() => {});
  });
