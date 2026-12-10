'use strict';

const { randomBytes } = require('node:crypto');
const assert = require('node:assert/strict');
const origin = 'https://selidiki.id';
const account = () => ({ email: `test-v191-${randomBytes(9).toString('hex')}@selidiki.id`, password: randomBytes(32).toString('base64url') });

async function call(path, { method = 'GET', body, bearer, cookie, browser = false } = {}) {
  return fetch(`${origin}/api/v1/${path}`, { method, redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}), ...(cookie ? { Cookie: cookie } : {}),
      ...(browser ? { Origin: origin, 'Sec-Fetch-Site': 'same-origin' } : {}) },
    body: body ? JSON.stringify(body) : undefined });
}

async function expectStatus(path, status, options) {
  const response = await call(path, options);
  assert.equal(response.status, status, `${options?.method || 'GET'} ${path}`);
  return response;
}

async function verifyAccountDeletion(web) {
  const credentials = account();
  let needsCleanup = true;
  try {
    await expectStatus('auth/signup', 201, { method: 'POST', body: { ...credentials, full_name: 'SELIDIKI Release QA' } });
    const login = await expectStatus('auth/login', 200, { method: 'POST', body: credentials });
    const cookie = login.headers.get('set-cookie')?.split(';')[0];
    const bearer = cookie?.match(/^selidiki_session=([A-Za-z0-9_-]{43})$/)?.[1];
    assert.ok(Boolean(bearer), 'Session header not available');
    if (!web) {
      // Missing category deliberately stops before any entity/report is created.
      await expectStatus('reports', 401, { method: 'POST', body: {} });
      await expectStatus('reports', 400, { method: 'POST', bearer, body: {} });
      await expectStatus('report', 400, { method: 'POST', cookie, body: {} });
      await expectStatus('auth/account', 200, { method: 'DELETE', bearer, body: { password: credentials.password } });
    } else {
      await expectStatus('public/account-deletion-request', 200, { method: 'POST', browser: true, body: { ...credentials, confirmed: true } });
    }
    needsCleanup = false;
    await expectStatus('auth/me', 401, { bearer });
    await expectStatus('auth/login', 401, { method: 'POST', body: credentials });
    console.log(`E2E ${web ? 'public web' : 'Bearer + cookie report authorization, no report persisted'}: PASS`);
  } finally {
    if (needsCleanup) {
      const res = await call('public/account-deletion-request', { method: 'POST', body: { ...credentials, confirmed: true } });
      if (![200, 401].includes(res.status)) console.error(`Temporary account cleanup not confirmed (HTTP ${res.status}).`);
    }
  }
}

(async () => {
  const list = await (await expectStatus('public/banks', 200)).json();
  const meta = await (await expectStatus('mobile/bootstrap-meta', 200)).json();
  for (const rows of [list.items, meta.banks]) {
    assert.equal(rows.length, 104);
    assert.equal(new Set(rows.filter(r => r.can_lookup && r.code && r.short_name).map(r => r.lookup_code)).size, 104);
  }
  console.log('Bank lookup: 104/104');
  await verifyAccountDeletion(false);
  await verifyAccountDeletion(true);
})().catch((error) => { console.error(error.message); process.exitCode = 1; });