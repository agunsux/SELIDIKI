import { setTimeout as delay } from 'node:timers/promises';

const origin = process.argv[2] || 'https://selidiki.id';
const base = new URL(origin);
if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.pathname !== '/' || base.search || base.hash) throw new Error('Expected an HTTP(S) origin');
const headers = { 'User-Agent': 'Googlebot' };
const sitemap = await fetch(new URL('/sitemap.xml', base), { headers, redirect: 'manual', signal: AbortSignal.timeout(15000) });
if (!sitemap.ok) throw new Error(`Sitemap returned ${sitemap.status}`);
const xml = await sitemap.text();
const urls = [...xml.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/g)].map((match) => match[1].trim().replaceAll('&amp;', '&'));
const results = [];
for (const url of urls) {
  if (new URL(url).origin !== base.origin) throw new Error(`Unexpected sitemap origin: ${url}`);
  try {
    const response = await fetch(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(15000) });
    const html = await response.text();
    const links = [...html.matchAll(/<link\b[^>]*>/gi)].map((match) => match[0]);
    const canonicals = links.filter((tag) => /\brel\s*=\s*["']canonical["']/i.test(tag)).map((tag) => tag.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1] || '');
    results.push({ url, status: response.status, canonicals });
  } catch (error) {
    results.push({ url, status: 'error', error: error.name });
  }
  await delay(300);
}
const counts = {};
for (const row of results) counts[row.status] = (counts[row.status] || 0) + 1;
const bad = results.filter((row) => row.status !== 200 || row.canonicals.length !== 1 || row.canonicals[0] !== row.url);
console.log(JSON.stringify({ total: results.length, counts, selfCanonical: results.filter((row) => row.status === 200 && row.canonicals.length === 1 && row.canonicals[0] === row.url).length, issues: bad }, null, 2));
if (bad.length || !results.length) process.exitCode = 1;