'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { AutomationError, createAutomationClient } = require('../../backend/scripts/automationHttp');
const { runExtractor } = require('../../backend/scripts/runMonthlySocialExtract');

const feeds = new Set([
  'ojk_satgas_pasti', 'bappebti_illegal', 'hagezi_tif', 'openphish', 'urlhaus_abuse_ch',
  'phishtank', 'threatfox_abuse_ch', 'phishing_database', 'crypto_scam_domains', 'cert_pl_phishing', 'phishing_army',
]);
const count = (value) => Number.isSafeInteger(value) && value >= 0 ? value : '—';
const metric = (label, value) => `- ${label}: ${count(value)}`;
const seed = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, '../../backend/seeds', `${name}.json`), 'utf8'));

function describeFeeds(rows, lines) {
  lines.push('', '| Sumber | Status | Baru | Diperbarui | Durasi (ms) |', '| --- | --- | ---: | ---: | ---: |');
  for (const { source, status, recordsIngested, recordsUpdated, durationMs, errorMessage } of rows) {
    const safeStatus = ['SUCCESS', 'FAILED', 'SKIPPED', 'ERROR'].includes(status) ? status : 'UNKNOWN';
    const http = /\bHTTP (\d{3})\b/i.exec(errorMessage)?.[1];
    lines.push(`| ${feeds.has(source) ? source : 'unknown'} | ${safeStatus}${http ? ` (HTTP ${http})` : ''} | ${count(recordsIngested)} | ${count(recordsUpdated)} | ${count(durationMs)} |`);
  }
}

async function runSync({ request, lines, dryRun, sources: rawSources = '' }) {
  const sources = [...new Set(rawSources.split(',').map((s) => s.trim()).filter(Boolean))];
  if (sources.some((source) => !feeds.has(source))) throw new AutomationError('Unknown feed in sources input');
  const curated = seed('public_curated_sync');
  if (!curated.items?.length || curated.items.length > 200) throw new AutomationError('Invalid curated seed size');
  for (const name of ['ojk_legal_pindar', 'ojk_legal_crypto', 'indonesia_banks', 'bi_legal_ewallet_pjp', 'ojk_legal_sekuritas', 'bappebti_illegal']) {
    const snapshot = seed(name);
    if (!snapshot.items?.length || !snapshot.source_reference?.startsWith('https://')) throw new AutomationError(`Invalid snapshot: ${name}`);
  }
  const ojk = seed('ojk_satgas_pasti');
  if (!ojk.items?.length || !ojk.url_indicators?.length) throw new AutomationError('Invalid OJK snapshot');
  if (dryRun) {
    lines.push(metric('Curated item tervalidasi (tanpa request)', curated.items.length));
    return 'DRY_RUN';
  }
  const path = '/api/v1/internal/seed-sync';
  const outcome = await request(path, { body: { mode: 'feeds', ...(sources.length ? { sources } : {}) }, timeoutMs: 120000 });
  describeFeeds(outcome.results ?? [], lines);
  lines.push('', metric('Feed berhasil', outcome.sourcesSucceeded), metric('Feed dicoba', outcome.sourcesAttempted),
    metric('Indikator baru', outcome.totalIngested), metric('Indikator diperbarui', outcome.totalUpdated));
  const uploaded = await request(path, { body: { origin: curated.origin, items: curated.items } });
  lines.push(metric('Curated diterima', uploaded.accepted), metric('Curated baru', uploaded.inserted), metric('Curated dilewati', uploaded.skipped));
  if (!outcome.sourcesSucceeded) throw new AutomationError('No feed succeeded; curated seed processed');
  return outcome.sourcesSucceeded === outcome.sourcesAttempted ? 'SUCCESS' : 'PARTIAL';
}

async function runBlog({ request, lines }) {
  const result = await request('/api/v1/internal/blog/publish-due', { body: {} });
  const slugs = (result.publishedSlugs ?? []).filter((slug) => /^[a-z0-9][a-z0-9-]{0,149}$/.test(slug));
  lines.push(metric('Artikel terbit', result.publishedCount));
  if (slugs.length) lines.push(`- Slug: ${slugs.map((slug) => `\`${slug}\``).join(', ')}`);
  return 'SUCCESS';
}

async function runMonthly({ request, lines, dryRun }) {
  // A dry run validates the production endpoint without contacting billable social providers.
  let extract;
  let providerFailure;
  try {
    extract = await runExtractor({ dryRun, env: dryRun ? {} : process.env });
  } catch (error) {
    if (!(error instanceof AutomationError) || !error.message.startsWith('Social provider ')) throw error;
    providerFailure = error;
    extract = { status: 'FAILED', provider: 'none', tweetsScanned: 0, stagedCount: 0, promotedCount: 0 };
  }
  lines.push(`- Ekstraksi X: ${dryRun ? 'SKIPPED (dry run)' : `${extract.status} (${extract.provider})`}`,
    metric('Tweet dipindai', extract.tweetsScanned), metric('Sinyal staged', extract.stagedCount),
    metric('Entitas dipromosikan', extract.promotedCount));
  const result = await request('/api/v1/internal/maintenance/monthly', { body: {
    dry_run: dryRun,
    provider: extract.provider,
    tweets_scanned: extract.tweetsScanned,
    signals_staged: extract.stagedCount,
    entities_promoted: extract.promotedCount,
    notes: `github_actions_monthly_day5:${extract.status}`,
  }, timeoutMs: dryRun ? 20000 : 180000 });
  lines.push(metric('Feed berhasil', result.feedsSynced), metric('Nomor di-decay', result.phonesDecayed),
    metric('Staging dibersihkan', result.stagingPruned));
  const rows = result.feedResults ?? [];
  if (rows.length) describeFeeds(rows, lines);
  try {
    const stats = await request('/api/v1/stats/public', { timeoutMs: 15000 });
    lines.push('', metric('Total indikator publik', stats.total_indicators));
  } catch (error) {
    if (/\bHTTP (401|403)\b/.test(error.message)) throw error;
    lines.push('', '- Statistik publik tidak tersedia.');
  }
  if (dryRun) return 'DRY_RUN';
  if (providerFailure) throw providerFailure;
  if (rows.length && !result.feedsSynced) throw new AutomationError('No monthly feed succeeded; maintenance completed');
  return rows.some((row) => row.status !== 'SUCCESS') ? 'PARTIAL' : 'SUCCESS';
}

async function main(mode, env) {
  const start = Date.now();
  const lines = [];
  let status = 'FAILED';
  let detail = '';
  try {
    const dryRun = env.DRY_RUN === 'true';
    const request = mode === 'sync' && dryRun ? undefined : createAutomationClient(env, { warn: console.warn });
    const run = { sync: runSync, blog: runBlog, monthly: runMonthly }[mode];
    status = await run({ request, lines, dryRun, sources: env.SYNC_SOURCES });
    if (status === 'PARTIAL') console.warn('::warning::Some feeds did not succeed; see the job summary.');
    if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, `status=${status}\n`);
  } catch (error) {
    detail = error instanceof AutomationError ? error.message : 'Unexpected automation error';
    if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, `error=${detail}\n`);
    console.error(detail);
    process.exitCode = 1;
  } finally {
    const summary = [`## SELIDIKI ${mode}`, '', `**${status}** · ${((Date.now() - start) / 1000).toFixed(1)} s`, '',
      ...(detail ? [`- Error: ${detail}`] : []), ...lines, ''].join('\n');
    if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
    console.log(summary);
  }
}

if (require.main === module) void main(process.argv[2], process.env);
module.exports = { runSync, runBlog, runMonthly };