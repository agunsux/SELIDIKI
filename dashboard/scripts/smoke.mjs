import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../..', import.meta.url));
const dashboard = join(root, 'dashboard');
const dbPath = join(root, 'backend', 'data', 'db.sqlite');
const jobs = [];
const temp = await mkdtemp(join(tmpdir(), 'selidiki-stage-c-'));
const sqlite = require('sqlite3');
const digest = async () => createHash('sha256').update(await readFile(dbPath)).digest('hex');
const before = await digest();
const jwtSecret = randomBytes(32).toString('hex');
const pilot = randomBytes(32).toString('hex');
const jwt = require('jsonwebtoken');
const token = (uid, role) => jwt.sign({ uid, role }, jwtSecret, { expiresIn: '5m' });
const admin = token('stage-c-moderator', 'admin');
const user = token('stage-c-reporter', 'user');
const phone = '+6281100000001';
const landingTitle = 'Pusat Pencarian & Deteksi Penipuan Digital Indonesia.';

async function freePort() {
  const socket = net.createServer();
  await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  return port;
}
function start(args, cwd, env) {
  const child = spawn(process.execPath, args, { cwd, env, stdio: ['ignore','pipe','pipe'], windowsHide: true });
  const job = { child, log: '' };
  child.stdout.on('data', chunk => { job.log = `${job.log}${chunk}`.slice(-6000); });
  child.stderr.on('data', chunk => { job.log = `${job.log}${chunk}`.slice(-6000); });
  jobs.push(job);
  return job;
}
async function ready(url, job) {
  for (let i = 0; i < 100; i++) {
    if (job.child.exitCode !== null) throw new Error(`Process exited (${job.child.exitCode})`);
    const response = await fetch(url, { signal: AbortSignal.timeout(1000) }).catch(() => null);
    if (response?.ok) { await response.body?.cancel(); return; }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Timed out waiting for HTTP server');
}
async function readOnly(filename, task) {
  const db = new sqlite.Database(filename, sqlite.OPEN_READONLY);
  const all = (sql, args = []) => new Promise((resolve,reject) => db.all(sql,args,(err,rows) => err ? reject(err) : resolve(rows)));
  try { return await task(all); }
  finally { await new Promise((resolve,reject) => db.close(err => err ? reject(err) : resolve())); }
}

try {
  const backendPort = await freePort();
  const webPort = await freePort();
  const backend = `http://127.0.0.1:${backendPort}`;
  const web = `http://127.0.0.1:${webPort}`;
  const env = {
    ...process.env, NODE_ENV:'production', VERCEL:'', JWT_SECRET:jwtSecret, CORS_ORIGIN:web, PILOT_API_KEYS:pilot,
    ENTITY_HMAC_SECRET:randomBytes(32).toString('hex'), SQLITE_DB_PATH:join(temp,'smoke.sqlite'), PORT:String(backendPort),
    BANK_VALIDATION_API_KEY:' ', GEMINI_API_KEY:' ', FIREBASE_CLIENT_EMAIL:' ', FIREBASE_PRIVATE_KEY:' ', GOOGLE_APPLICATION_CREDENTIALS:' ',
    ENABLE_DATABASE_SWITCHING:'false', ENABLE_POSTGRES:'false', ENABLE_FIRESTORE:'true', DATABASE_PROVIDER:'FIRESTORE',
    ENABLE_CRON:'false', TRUST_PROXY:'1', SELIDIKI_SUPPORT_URL:'https://support.example.test/selidiki',
  };
  // No real credentials are inherited by Next. The seed CLI only writes to the temporary DB.
  const seed = spawnSync(process.execPath, ['backend/scripts/seedInitialData.js'], { cwd:root, env:{ ...env, NODE_ENV:'test' }, encoding:'utf8' });
  assert.equal(seed.status, 0, seed.stderr);
  console.log(`Temp seed: ${seed.stdout.trim()}`);
  const bankSeed = spawnSync(process.execPath, ['-e', "require('./backend/services/verifiedEntityService').seed().then(() => require('./backend/db/knex').destroy()).catch(() => { process.exitCode = 1; })"], { cwd:root, env:{ ...env, NODE_ENV:'test' }, encoding:'utf8', timeout:10000 });
  assert.equal(bankSeed.status, 0, 'Temporary database bank-directory seed failed');
  const api = start(['backend/server.js'], root, env);
  await ready(`${backend}/health`, api);
  const frontend = start([require.resolve('next/dist/bin/next'), 'start', '-H', '127.0.0.1', '-p', String(webPort)], dashboard, {
    ...process.env, NODE_ENV:'production', NEXT_TELEMETRY_DISABLED:'1', SELIDIKI_API_BASE_URL:backend, SELIDIKI_INTERNAL_API_KEY:pilot,
    SELIDIKI_INTEREST_EMAIL:'demo@example.test', SELIDIKI_SHOWCASE_SLUG:'',
  });
  await ready(web, frontend);
  const landingHtml = await (await fetch(web)).text();
  const heading = landingHtml.match(/<h1 id="landing-title">([\s\S]*?)<\/h1>/)?.[1];
  assert.equal(heading?.replace(/<[^>]*>/g, '').replaceAll('&amp;', '&').replace(/\s+/g, ' ').trim(), landingTitle);
  assert(!landingHtml.includes(pilot));
  async function bff(path, method = 'GET', body, bearer, status = 200, extra = {}) {
    const response = await fetch(`${web}/api/selidiki/${path}`, { method, headers:{ ...(body ? {'Content-Type':'application/json'} : {}), ...(bearer ? {Authorization:`Bearer ${bearer}`} : {}), ...extra }, body:body ? JSON.stringify(body) : undefined });
    const text = await response.text();
    assert.equal(response.status,status,`${method} ${path} returned ${response.status}`);
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert(!text.includes(pilot) && !text.includes(admin));
    return JSON.parse(text);
  }
  const check = () => bff('entity/check','POST',{type:'PHONE',value:phone});
  await bff('admin/reports', 'GET', undefined, undefined, 401, {'X-API-Key':pilot});
  await bff('admin/reports', 'GET', undefined, user, 403);
  await bff('admin/reports?status=PENDING&status=APPROVED','GET',undefined,admin,400);
  await bff('entity/check','POST',{type:'PHONE',value:phone},undefined,200,{'X-API-Key':'browser-value-is-not-forwarded'});
  console.log('BFF: browser key ignored; anonymous admin 401; user admin 403; duplicate filter 400; no-store');
  for (const path of ['admin/metrics', 'admin/api-keys']) {
    await bff(path, 'GET', undefined, undefined, 401);
    await bff(path, 'GET', undefined, user, 403);
  }
  for (const path of ['admin/metrics', 'openapi.json']) {
    const res = await fetch(`${backend}/api/v1/${path}`, { headers: path === 'admin/metrics' ? { Authorization: `Bearer ${admin}` } : {} });
    assert.equal(res.status, 200);
    if (path === 'openapi.json') assert.equal((await res.json()).openapi, '3.1.0');
    else await res.json();
    console.log(`GET /api/v1/${path}: ${res.status}`);
  }
  const sitemap = await (await fetch(`${web}/sitemap.xml`)).text();
  const robots = await (await fetch(`${web}/robots.txt`)).text();
  const paths = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => new URL(match[1]).pathname);
  for (const path of ['/', '/check', '/lapor', '/sanggah', '/modus', '/developers', '/privacy', '/verify']) assert(paths.includes(path), `Missing sitemap route: ${path}`);
  assert.match(robots, /Disallow: \/admin\b/);
  assert.match(robots, /Disallow: \/api\//);
  console.log('SEO: sitemap contains all 8 required routes; robots disallows /admin and /api/');
  const { apiKey, record } = await bff('admin/api-keys', 'POST', {
    clientName: 'Pilot smoke', contactEmail: 'pilot@example.test', plan: 'PILOT', monthlyQuota: 2,
  }, admin, 201);
  assert.equal(record.monthlyQuota, 2);
  assert.equal(typeof apiKey, 'string');
  assert(!JSON.stringify(await bff('admin/api-keys', 'GET', undefined, admin)).includes(apiKey));
  const quotaCheck = () => fetch(`${backend}/api/v1/entity/check`, {
    method: 'POST', headers: { 'X-API-Key': apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'PHONE', value: phone }),
  });
  for (const remaining of ['1', '0']) {
    const res = await quotaCheck();
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('X-Quota-Remaining'), remaining);
    await res.json();
    console.log(`B2B quota=2: ${res.status}, X-Quota-Remaining: ${remaining}`);
  }
  const exhausted = await quotaCheck();
  assert.equal(exhausted.status, 429);
  await exhausted.json();
  console.log(`B2B third request: ${exhausted.status}`);
  const keyPath = `admin/api-keys/${record.id}`;
  for (const [token, status] of [[undefined, 401], [user, 403], [admin, 200]]) {
    await bff(keyPath, 'PATCH', { status: 'REVOKED' }, token, status);
  }
  const revoked = await quotaCheck();
  assert.equal(revoked.status, 401);
  await revoked.json();
  console.log(`B2B after revoke: ${revoked.status}`);
  const queue = await bff('admin/reports?status=PENDING&limit=100','GET',undefined,admin);
  const fixture = queue.reports.find(r => r.entity.type === 'PHONE' && r.entity.maskedDisplay.endsWith('0001'));
  assert(fixture);
  // Pending reports can contribute to velocity, but not to approved-report score.
  assert.equal((await check()).risk.breakdown.reports,0);
  await bff(`admin/reports/${fixture.id}`,'PATCH',{status:'APPROVED',scoreDelta:75},admin);
  const high = await check();
  assert.equal(high.risk.label,'RISIKO_TINGGI'); assert(high.risk.score >= 75);
  assert.deepEqual(Object.keys(high.risk.breakdown).sort(),['base','content','reports','velocity']);
  assert.equal(high.velocity.reportsLast24h,1); assert.equal(high.confidence.factors.uniqueReporters,1);
  console.log(`Seeded high risk: ${JSON.stringify({risk:high.risk,velocity:high.velocity,confidence:high.confidence})}`);
  const analysis = await bff('scam/analyze','POST',{text:`Buka undangan.apk. Wajib DP dulu, tidak bisa COD. BCA 0000000007. WA ${phone}.`});
  const signals = analysis.signals.map(s => s.code);
  assert(signals.includes('APK_MALWARE_LURE') && signals.includes('NON_ESCROW_DP_PRESSURE_COD_REFUSAL'));
  assert.deepEqual(analysis.extractedEntities.map(e => e.type).sort(),['BANK_ACCOUNT','PHONE']);
  console.log(`Chat: ${analysis.risk.score}/100; ${signals.join(', ')}; ${analysis.extractedEntities.map(e => e.maskedDisplay).join(', ')}`);
  const reportInput = { type:'PHONE', value:phone, category:'dp_scam', province:'Jawa Barat', description:'Skenario uji sintetis.' };
  await bff('reports','POST',reportInput,undefined,401);
  const report = await bff('reports','POST',reportInput,user,201);
  await bff('reports','POST',reportInput,user,409);
  assert.equal(report.status,'PENDING'); assert.equal((await check()).risk.breakdown.reports,high.risk.breakdown.reports);
  const approval = await bff(`admin/reports/${report.reportId}`,'PATCH',{status:'APPROVED',scoreDelta:10},admin);
  assert(approval.auditId && approval.scoreUpdate.historyId);
  assert.equal(approval.scoreUpdate.newScore,approval.scoreUpdate.previousScore + 10);
  assert.equal((await check()).risk.breakdown.reports,approval.scoreUpdate.newScore);
  await bff(`admin/reports/${report.reportId}`,'PATCH',{status:'APPROVED',scoreDelta:10},admin,409);
  const ledger = await readOnly(env.SQLITE_DB_PATH, all => all('SELECT previous_score, delta, new_score FROM risk_score_history WHERE id = ?', [approval.scoreUpdate.historyId]));
  assert.deepEqual(ledger,[{ previous_score:approval.scoreUpdate.previousScore, delta:10, new_score:approval.scoreUpdate.newScore }]);
  console.log(`Report: HTTP 201 ${report.status}; duplicate 409; approved ledger ${JSON.stringify(ledger[0])}; repeat approval 409`);
  const dispute = await bff('disputes','POST',{type:'PHONE',value:phone,claimantContact:'fixture@example.invalid',reason:'Skenario koreksi sintetis.'},undefined,201);
  assert.equal((await check()).disputeStatus,'OPEN');
  assert((await bff('admin/disputes?status=OPEN','GET',undefined,admin)).disputes.some(d => d.id === dispute.disputeId));
  console.log(`Dispute: HTTP 201 ${dispute.status}; lookup OPEN; listed in admin queue`);
  await bff(`admin/disputes/${dispute.disputeId}`,'PATCH',{status:'RESOLVED_CLEARED'},admin);
  assert.equal((await check()).disputeStatus,'RESOLVED_CLEARED');
  const slug = 'kopi-bandung-official';
  await bff('admin/merchants','POST',{slug,businessName:'Kopi Bandung',category:'Kedai kopi',city:'Bandung',officialPhone:'+6281100000196',officialBankCode:'BCA',officialBankAccount:'0000090196',verificationLevel:'PILOT'},admin,201);
  const merchant = await bff(`merchants/${slug}`);
  assert(merchant.verified && merchant.status === 'CLEAN');
  const response = await fetch(`${web}/toko/${slug}`);
  const html = await response.text();
  assert(response.ok && html.includes('TERVERIFIKASI') && html.includes('Kopi Bandung') && html.includes('BCA ****0196') && !html.includes(pilot));
  const shortLink = await fetch(`${web}/v/${slug}`, { redirect: 'manual' });
  assert.equal(shortLink.status, 308);
  assert.equal(shortLink.headers.get('location'), `/toko/${slug}`);
  assert.equal((await fetch(`${web}/verify`)).status, 200);
  const missing = await fetch(`${web}/toko/toko-tidak-ada`);
  assert.equal(missing.status,404); assert((await missing.text()).includes('Toko tidak ditemukan.'));
  console.log(`Merchant: HTTP ${response.status} /toko/${slug}; ${merchant.name}, ${merchant.city}, ${merchant.officialChannels.accountMasked}; missing HTTP ${missing.status}`);
  for (const [path, text] of [['/pricing','Verified Seller Trust Badge'], ['/verify','Nama usaha / lapak'], ['/toko/contoh','Kedai Contoh']]) {
    const page = await fetch(`${web}${path}`);
    assert.equal(page.status, 200, path);
    const content = await page.text();
    assert(content.includes(text), path);
    if (path === '/pricing') assert(content.includes(env.SELIDIKI_SUPPORT_URL));
  }
  const exampleRedirect = await fetch(`${web}/v/contoh`, { redirect: 'manual' });
  assert.equal(exampleRedirect.status, 308);
  assert.equal(exampleRedirect.headers.get('location'), '/toko/contoh');
  const countMerchants = async () => (await readOnly(env.SQLITE_DB_PATH, all => all('SELECT COUNT(*) AS n FROM merchants')))[0].n;
  const beforeApply = await countMerchants();
  const invalidApply = await fetch(`${backend}/api/v1/merchants/apply`, { method:'POST', headers:{'Content-Type':'application/json'}, body:'{}' });
  assert.equal(invalidApply.status, 400);
  assert.equal(await countMerchants(), beforeApply);
  const banks = await bff('public/banks');
  assert(banks.items.some(bank => bank.lookup_code === 'BCA' && bank.can_lookup));
  const application = { business_name:'Warung Smoke', slug:'warung-smoke-v110', category:'warung_agent', plan_tier:'warung_pilot_free', store_links:[], phone:'+6281100000197', bank_code:'BCA', account_number:'0000090197', account_holder_name:'Pemilik Uji' };
  const applied = await bff('merchants/apply', 'POST', application, undefined, 201);
  assert.equal(applied.status,'PENDING');
  assert.match(applied.verification_code, /^SLD-[A-F0-9]{8}$/);
  const publicProfile = () => fetch(`${backend}/api/v1/public/merchants/${application.slug}`);
  assert.equal((await publicProfile()).status,404);
  await bff('admin/merchants','GET',undefined,undefined,401);
  const pending = (await bff('admin/merchants?status=PENDING','GET',undefined,admin)).items.find(item => item.slug === application.slug);
  assert(pending);
  const moderateMerchant = action => bff(`admin/merchants/${pending.id}/status`,'PATCH',{action},admin);
  assert.equal((await moderateMerchant('APPROVE')).effectiveStatus,'VERIFIED');
  const liveProfile = await publicProfile();
  assert.equal(liveProfile.status,200);
  const publicText = await liveProfile.text();
  assert(![application.phone, application.account_number, applied.verification_code, application.account_holder_name].some(value => publicText.includes(value)));
  assert.equal(JSON.parse(publicText).status,'VERIFIED');
  const merchantLookup = () => bff('search/universal','POST',{query:application.phone});
  assert.equal((await merchantLookup()).verified_merchant?.slug, application.slug);
  await bff('reports','POST',{type:'BANK_ACCOUNT',value:application.account_number,bankCode:'BCA',category:'phishing',evidenceMetadata:{kind:'screenshot'}},user,201);
  const suspended = await (await publicProfile()).json();
  assert.deepEqual([suspended.status,suspended.activeReportCount,suspended.verified],['UNDER_REVIEW',1,false]);
  const suspendedLookup = await merchantLookup();
  assert.equal(suspendedLookup.merchant_status,'UNDER_REVIEW');
  assert.equal(suspendedLookup.verified_merchant,undefined);
  const suspendedHtml = await (await fetch(`${web}/toko/${application.slug}`)).text();
  assert(suspendedHtml.includes('SEDANG DITINJAU') && !suspendedHtml.includes('>TERVERIFIKASI<'));
  assert.equal((await moderateMerchant('REVOKE')).effectiveStatus,'REVOKED');
  console.log('v1.10: pricing/verify/example 200; example redirect 308; invalid apply 400 and no insert; PENDING → VERIFIED → dynamic UNDER_REVIEW → REVOKED; lookup badge removed');
  const manifest = await (await fetch(`${web}/manifest.webmanifest`, { redirect:'error' })).json();
  assert.equal(manifest.display,'standalone');
  for (const icon of manifest.icons) {
    const png = Buffer.from(await (await fetch(`${web}${icon.src}`)).arrayBuffer());
    const [w,h] = icon.sizes.split('x').map(Number);
    assert.equal(png.readUInt32BE(16),w); assert.equal(png.readUInt32BE(20),h);
  }
  const serviceWorker = await fetch(`${web}/sw.js`, { redirect:'error' });
  assert.equal(serviceWorker.status, 200);
  assert.equal(serviceWorker.headers.get('cache-control'), 'no-cache, no-store, must-revalidate');
  assert.equal(serviceWorker.headers.get('service-worker-allowed'), '/');
  const offline = await fetch(`${web}/offline`, { redirect:'error' });
  assert.equal(offline.status, 200);
  assert.equal(offline.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.match(await offline.text(), /Coba Lagi/);
  assert.match(landingHtml, /rel="manifest" href="\/manifest\.webmanifest"/);
  assert.match(landingHtml, /rel="apple-touch-icon"[^>]*href="\/icons\/apple-touch-icon\.png"/);
  assert((await fetch(`${web}/opengraph-image`)).ok);
  console.log('PWA: manifest standalone; PNG icons 192×192 and 512×512; service worker and OpenGraph image HTTP 200');
  if (process.env.SELIDIKI_SMOKE_BROWSER) {
    const { chromium } = require('playwright-core');
    const browser = await chromium.launch({ executablePath: process.env.SELIDIKI_SMOKE_BROWSER, headless:true });
    try {
      const page = await browser.newPage({ viewport:{ width:375, height:812 } });
      page.setDefaultTimeout(6000);
      // Production's unified listener serves /api/v1 from Express, not Next.
      await page.route(`${web}/api/v1/auth/me`, async route => {
        const upstream = await route.fetch({ url:`${backend}/api/v1/auth/me` });
        await route.fulfill({ response:upstream });
      });
      const errors = [];
      page.on('pageerror', err => errors.push(err.message));
      page.on('console', msg => {
        if (msg.type() !== 'error' || (msg.location().url === `${web}/api/v1/auth/me` && msg.text().includes('401'))) return;
        errors.push(`${msg.text()} (${msg.location().url})`);
      });
      const layout = async (label, width) => {
        const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth));
        assert.equal(overflow, 0, `${label} overflows at ${width}px`);
        assert.deepEqual(errors, [], `${label} console/page errors`);
      };
      await page.goto(web);
      await page.getByRole('heading',{name:landingTitle,exact:true}).waitFor();
      for (const width of [375,1280]) {
        await page.setViewportSize({width,height:812});
        for (const path of ['/', '/check', '/modus', '/developers', '/privasi', '/syarat', '/pricing', '/verify', '/toko/contoh']) {
          assert((await page.goto(`${web}${path}`))?.ok(), `${path} should render`);
          await layout(path, width);
        }
        await page.goto(`${web}/modus`);
        const examples = page.getByRole('button', { name: /Uji Contoh Pesan Ini/ });
        assert(await examples.count() > 0);
        const [scan] = await Promise.all([
          page.waitForResponse(res => res.url().endsWith('/api/selidiki/scam/analyze') && res.request().method() === 'POST'),
          examples.first().click(),
        ]);
        await page.waitForURL(`${web}/check`);
        assert.equal(scan.status(), 200);
        const text = await page.getByRole('textbox', { name: /Isi pesan WhatsApp/ }).inputValue();
        assert.match(text, /\.apk/i);
        assert.equal(scan.request().postDataJSON().text, text);
        await layout('/modus → /check', width);
        assert((await page.goto(`${web}/admin`))?.ok());
        await page.getByText('Masuk dengan Token JWT Moderator (Legacy)',{exact:true}).click();
        await page.getByLabel('Token akses moderator').fill(admin);
        await page.getByRole('button', { name: 'Masuk', exact: true }).click();
        for (const [tab, body] of [
          ['Antrean Laporan', 'Laporan menunggu tinjauan'], ['Antrean Sanggahan', 'Sanggahan terbuka'],
          ['Registrasi Lencana Usaha', 'Alamat pendek toko'], ['Metrik & Audit 90 Hari', 'Kunci B2B Aktif'],
          ['Kunci API B2B', 'Pilot smoke'],
        ]) {
          await page.getByRole('button', { name: tab, exact: true }).click();
          await page.getByText(body, { exact: true }).first().waitFor();
          await layout(`/admin · ${tab}`, width);
        }
        await page.getByRole('button', { name: 'Keluar', exact: true }).click();
        console.log(`Chromium ${width}px: /, /check, /modus, /developers, /admin (5 tabs); auto-scan HTTP 200; overflow=0px, console/page errors=0`);
      }
      for (const [value, detected] of [[phone,'PHONE'], ['BRI 0000000025','BANK_ACCOUNT'], ['Jangan bagikan OTP.','MESSAGE']]) {
        await page.goto(web);
        await page.locator('[data-quick-value]').fill(value);
        const [lookedUp] = await Promise.all([
          page.waitForResponse(res => res.url().endsWith('/search/universal') && res.request().method() === 'POST'),
          page.getByRole('button',{name:/Cek sekarang/}).click(),
        ]);
        assert.equal(lookedUp.status(),200);
        assert.equal((await lookedUp.json()).detectedType,detected);
        await page.getByRole('region',{name:'Hasil pencarian universal SELIDIKI'}).waitFor();
        assert(await page.evaluate(value => ![...Object.values(localStorage), ...Object.values(sessionStorage)].some(stored => stored.includes(value)), value));
      }
      await page.goto(`${web}/check`);
      await page.getByRole('button',{name:/Pindai Teks Chat/}).click();
      await page.getByRole('button',{name:'Undangan APK',exact:true}).click();
      await page.getByRole('button',{name:'Pindai pesan',exact:true}).click();
      await page.getByRole('button',{name:'Cek Entitas Ini',exact:true}).click();
      await page.getByRole('heading',{name:'+62811****0001',exact:true}).waitFor();
      await page.getByRole('link',{name:'Ajukan Sanggahan / Koreksi',exact:true}).click();
      await page.waitForURL(`${web}/sanggah`);
      const prefilled = page.getByRole('textbox',{name:'Nomor HP atau WhatsApp'});
      await page.waitForFunction(value => [...document.querySelectorAll('input')].some(input => input.value === value), phone);
      assert.equal(await prefilled.inputValue(),phone);
      assert(!page.url().includes('62811'));
      await page.goto(`${web}/lapor`);
      assert.equal(await page.locator('select[name="province"] option:not([disabled])').count(),38);
      await page.goto(`${web}/admin`);
      await page.getByText('Masuk dengan Token JWT Moderator (Legacy)',{exact:true}).click();
      await page.getByLabel('Token akses moderator').fill(admin);
      await page.getByRole('button',{name:'Masuk',exact:true}).click();
      await page.getByRole('heading',{name:'Laporan menunggu tinjauan'}).waitFor();
      assert(await page.evaluate(value => sessionStorage.getItem('selidiki-moderator') === value && !Object.values(localStorage).includes(value), admin));
      await page.getByRole('button',{name:'Keluar',exact:true}).click();
      await page.getByRole('heading',{name:'Masuk sebagai moderator'}).waitFor();
      assert.equal(await page.evaluate(() => sessionStorage.getItem('selidiki-moderator')),null);
      await page.goto(web);
      await page.waitForFunction(async () => Boolean((await navigator.serviceWorker.getRegistration())?.active));
      await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
      for (const width of [375,1280]) {
        await page.setViewportSize({width,height:812});
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
      console.log('Chromium: 375px and 1280px layouts; universal phone/bank/chat; chat lookup, dispute prefill, reporting, moderation, and service worker');
      assert.deepEqual(errors, []);
      await page.context().setOffline(true);
      await page.goto(`${web}/?source=pwa`);
      await page.getByRole('heading', { name:'Koneksi terputus.' }).waitFor();
      await page.getByRole('button', { name:'Coba Lagi' }).waitFor();
      console.log('Chromium offline: navigation uses the cached fallback');
    } finally { await browser.close(); }
  }
} catch (err) {
  console.error(err);
  for (const job of jobs) console.error(job.log);
  process.exitCode = 1;
} finally {
  for (const { child } of jobs) {
    if (child.exitCode === null && child.signalCode === null) { const exit = once(child,'exit'); child.kill(); await exit; }
  }
  await rm(temp,{recursive:true,force:true,maxRetries:4,retryDelay:100});
  const rows = await readOnly(dbPath, async all => {
    const tables = await all("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name");
    const result = {};
    for (const { name } of tables) result[name] = (await all(`SELECT count(*) AS n FROM "${name.replaceAll('"','""')}"`))[0].n;
    return result;
  });
  assert(Object.values(rows).every(n => n === 0));
  assert.equal(await digest(),before);
  console.log(`Default SQLite (read-only): ${JSON.stringify(rows)}`);
  console.log(`Default SQLite SHA256 unchanged: ${before}`);
}