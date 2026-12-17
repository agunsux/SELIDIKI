#!/usr/bin/env node
'use strict';

/**
 * SELIDIKI v1.11-A — Monthly Public X Fraud Signal Extractor CLI (Plug-and-Play).
 *
 * Runs via GitHub Actions on the 5th of every month (09:00 WIB / 02:00 UTC) or manually.
 * - Priority #1: TwitterAPI.io (`TWITTERAPI_IO_KEY`)
 * - Priority #2: Apify X Search Actor (`APIFY_TOKEN`)
 * - Budget cap: `MONTHLY_TWEET_BUDGET_CAP` (default 2000 tweets/month)
 * - Anti-defamation & UU PDP No. 27/2022:
 *   * Public X posts ONLY, skips retweets/duplicate replies
 *   * Extracts ONLY phone/bank+account candidates from posts with strong scam context
 *   * Hashes X author ID locally with SHA-256 (`author_hash`), discards raw tweet immediately
 *   * Never stores or sends raw tweet text, username, or profile URL
 *   * Gracefully prints SKIPPED and exits 0 if neither provider secret is configured
 */
const fs = require('node:fs');
const { extractSocialSignalsFromText, hashAuthorId } = require('../utils/socialTextExtractor');
const { AutomationError, clean, createAutomationClient } = require('./automationHttp');

const DEFAULT_TWEET_BUDGET = 2000;
const REQUEST_TIMEOUT_MS = 30_000;

function buildSearchQueries(now = new Date()) {
  const since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return [
    `("penipu" OR "penipuan" OR "ketipu" OR "scammer") ("BCA" OR "BRI" OR "BNI" OR "Mandiri" OR "SeaBank" OR "DANA" OR "OVO" OR "GoPay") lang:id -is:retweet since:${since}`,
    `("hati-hati rekening" OR "blokir rekening" OR "penipuan" OR "nipu") ("081" OR "082" OR "085" OR "087" OR "089" OR "+628") lang:id -is:retweet since:${since}`,
  ];
}

function isRetweetPost(post) {
  const text = String(post?.text || post?.full_text || '').trim();
  if (!text || text.startsWith('RT @')) return true;
  if (post?.isRetweet === true || post?.retweeted_tweet) return true;
  return false;
}

function resolveAuthorId(post) {
  return String(
    post?.author?.id ||
      post?.author?.rest_id ||
      post?.authorId ||
      post?.user?.id_str ||
      post?.user_id ||
      post?.author?.userName ||
      post?.author?.username ||
      ''
  ).trim();
}

function resolveSeenAt(post, fallbackIso) {
  const raw = post?.createdAt || post?.created_at || null;
  if (!raw) return fallbackIso;
  const ts = Date.parse(String(raw));
  return Number.isFinite(ts) ? new Date(ts).toISOString() : fallbackIso;
}

async function fetchFromTwitterApiIo({ apiKey, queries, budgetCap, fetchImpl = global.fetch }) {
  const tweets = [];
  const seenIds = new Set();

  for (const query of queries) {
    if (tweets.length >= budgetCap) break;
    let cursor = '';
    for (let page = 0; page < 10 && tweets.length < budgetCap; page++) {
      const url = new URL('https://api.twitterapi.io/twitter/tweet/advanced_search');
      url.searchParams.set('query', query);
      url.searchParams.set('queryType', 'Latest');
      if (cursor) url.searchParams.set('cursor', cursor);

      const res = await fetchImpl(url.toString(), {
        method: 'GET',
        headers: { 'X-API-Key': apiKey, Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) {
        throw new Error(`TwitterAPI.io HTTP ${res.status}`);
      }
      const data = await res.json();
      const batch = Array.isArray(data?.tweets) ? data.tweets : [];
      if (!batch.length) break;

      for (const item of batch) {
        if (tweets.length >= budgetCap) break;
        const id = String(item?.id || '');
        if (id && seenIds.has(id)) continue;
        if (id) seenIds.add(id);
        tweets.push(item);
      }

      cursor = data?.has_next_page && data?.next_cursor ? String(data.next_cursor) : '';
      if (!cursor) break;
    }
  }
  return tweets;
}

async function fetchFromApify({ token, queries, budgetCap, fetchImpl = global.fetch }) {
  const actorId = encodeURIComponent(process.env.APIFY_X_ACTOR_ID?.trim() || 'apidojo~tweet-scraper');
  const url = `https://api.apify.com/v2/acts/${actorId}/run-sync-get-dataset-items`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${token}` },
    redirect: 'error',
    body: JSON.stringify({
      searchTerms: queries,
      maxItems: budgetCap,
      sort: 'Latest',
      tweetLanguage: 'id',
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    throw new Error(`Apify HTTP ${res.status}`);
  }
  const items = await res.json();
  return Array.isArray(items) ? items.slice(0, budgetCap) : [];
}

function processTweetsInMemory(tweets, nowIso = new Date().toISOString()) {
  const signals = [];
  const seenKeys = new Set();

  for (const post of tweets) {
    if (isRetweetPost(post)) continue;
    const rawAuthor = resolveAuthorId(post);
    const authorHash = hashAuthorId(rawAuthor);
    if (!authorHash) continue;

    const text = String(post?.text || post?.full_text || '');
    const seenAt = resolveSeenAt(post, nowIso);
    const extracted = extractSocialSignalsFromText(text, { authorId: authorHash, seenAt });

    // Raw tweet text is immediately dropped after in-memory extraction
    for (const sig of extracted) {
      const dedup = `${sig.entity_type}|${sig.bank_code || ''}|${sig.normalized_value}|${sig.author_hash}`;
      if (seenKeys.has(dedup)) continue;
      seenKeys.add(dedup);
      signals.push(sig);
    }
  }

  return signals;
}

async function runExtractor({ env = process.env, fetchImpl = global.fetch, dryRun = false, now = new Date() } = {}) {
  const twitterApiKey = clean(env.TWITTERAPI_IO_KEY);
  const apifyToken = clean(env.APIFY_TOKEN);
  const request = !dryRun && clean(env.SELIDIKI_API_URL) && clean(env.SELIDIKI_INTERNAL_API_KEY)
    ? createAutomationClient(env, { fetchImpl }) : null;
  const budgetCap = Math.min(
    Math.max(10, Number.parseInt(String(env.MONTHLY_TWEET_BUDGET_CAP || DEFAULT_TWEET_BUDGET), 10) || DEFAULT_TWEET_BUDGET),
    5000
  );

  if (!twitterApiKey && !apifyToken) {
    return {
      status: 'SKIPPED',
      provider: 'none',
      reason: 'SKIPPED: no social provider secret configured',
      tweetsScanned: 0,
      signalsExtracted: 0,
      stagedCount: 0,
      promotedCount: 0,
      skippedCount: 0,
    };
  }

  const provider = twitterApiKey ? 'twitterapi_io' : 'apify';
  const queries = buildSearchQueries(now);
  let tweets;
  try {
    tweets = twitterApiKey
      ? await fetchFromTwitterApiIo({ apiKey: twitterApiKey, queries, budgetCap, fetchImpl })
      : await fetchFromApify({ token: apifyToken, queries, budgetCap, fetchImpl });
  } catch (error) {
    const status = /^(?:TwitterAPI\.io|Apify) HTTP (\d{3})$/.exec(error?.message)?.[1];
    throw new AutomationError(`Social provider ${provider}: ${status ? `HTTP ${status}` : 'request or response failed'}`);
  }

  const signals = processTweetsInMemory(tweets, now.toISOString());

  if (dryRun || !request) {
    return {
      status: dryRun ? 'DRY_RUN' : 'SKIPPED_NO_TARGET',
      provider,
      tweetsScanned: tweets.length,
      signalsExtracted: signals.length,
      stagedCount: 0,
      promotedCount: 0,
      skippedCount: 0,
    };
  }

  let stagedCount = 0;
  let promotedCount = 0;
  let skippedCount = 0;

  // Send in clean chunks <= 500 signals without raw tweet text or author usernames
  const chunkSize = 500;
  const batches = signals.length > 0 ? [] : [[]];
  for (let i = 0; i < signals.length; i += chunkSize) {
    batches.push(signals.slice(i, i + chunkSize));
  }

  for (const batch of batches) {
    const payload = await request('/api/v1/internal/social-signals/ingest', {
      body: {
        provider,
        tweets_scanned: tweets.length,
        signals: batch,
      },
      timeoutMs: REQUEST_TIMEOUT_MS,
    });
    stagedCount += Number(payload?.stagedCount || 0);
    promotedCount += Number(payload?.promotedCount || 0);
    skippedCount += Number(payload?.skippedCount || 0);
  }

  return {
    status: 'SUCCESS',
    provider,
    tweetsScanned: tweets.length,
    signalsExtracted: signals.length,
    stagedCount,
    promotedCount,
    skippedCount,
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run') || /^(true|1)$/i.test(String(process.env.DRY_RUN || ''));
  const outputFileArg = args.find((a) => a.startsWith('--out='));
  const outputFile = outputFileArg ? outputFileArg.slice('--out='.length) : null;

  runExtractor({ dryRun })
    .then((summary) => {
      if (summary.status === 'SKIPPED') {
        console.log(summary.reason);
      } else {
        console.log('[SELIDIKI monthly-social-extract]', JSON.stringify(summary));
      }
      if (outputFile) {
        fs.writeFileSync(outputFile, JSON.stringify(summary, null, 2) + '\n', 'utf8');
      }
    })
    .catch((err) => {
      console.error('[SELIDIKI monthly-social-extract] failed:', err instanceof AutomationError ? err.message : 'unexpected error');
      process.exitCode = 1;
    });
}

module.exports = {
  runExtractor,
  buildSearchQueries,
  processTweetsInMemory,
  fetchFromTwitterApiIo,
  fetchFromApify,
  DEFAULT_TWEET_BUDGET,
};
