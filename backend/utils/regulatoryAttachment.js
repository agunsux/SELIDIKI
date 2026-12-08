'use strict';

const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { normalizeUrlOrDomain } = require('./entityNormalizer');

// Shared platforms/shorteners are deliberately excluded, not reduced to a platform-wide hit.
const shared = 'facebook.com fb.com instagram.com linkedin.com x.com twitter.com tiktok.com threads.com threads.net t.me telegram.me telegram.org whatsapp.com wa.me youtube.com youtu.be google.com google.co.id share.google apple.com appsflyer.com bit.ly tinyurl.com linktr.ee s.id linkbio.co softonic.com medium.com'.split(' ');

function evidenceUrl(raw) {
  const candidate = raw.trim().replace(/^hxxp/i, 'http').replaceAll('[.]', '.');
  if (!/^(?:https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(?:[/?#][^\s]*)?$/i.test(candidate)) return null;
  try {
    const parsed = new URL(/^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`);
    // Lookup omits queries/fragments and truncates paths; never widen this evidence.
    if (parsed.search || parsed.hash || parsed.pathname.replace(/\/+$/, '').length > 180) return null;
    const item = normalizeUrlOrDomain(candidate);
    if (shared.some((root) => item.domain === root || item.domain.endsWith(`.${root}`))) return null;
    return item;
  } catch { return null; }
}

function parseAttachmentUrls(text, evidence) {
  const items = new Map();
  let category = evidence.category;
  for (const line of text.split(/\r?\n/)) {
    if (category !== 'pbk_ilegal') {
      if (/^\s*(?:Impersonasi|Pinjaman Pribadi Ilegal)\s*$/i.test(line)) break;
      if (/^\s*Investasi Ilegal\s*$/i.test(line)) category = 'investasi_ilegal';
    }
    const url = line.match(/^\s*\d+[.)]?\s+(\S+)/)?.[1];
    const item = url && evidenceUrl(url);
    if (!item) continue;
    if (!items.has(item.canonical)) items.set(item.canonical, { ...evidence, category, urls: [item.canonical] });
  }
  return [...items.values()];
}

function extractAttachment(file) {
  return /\.pdf$/i.test(file) ? execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', file, '-'], {
    encoding: 'utf8', timeout: 15_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true,
  }) : fs.readFileSync(file, 'utf8');
}

module.exports = { parseAttachmentUrls, extractAttachment, evidenceUrl };