const { createAutomationClient } = require('../scripts/automationHttp');
const { runSync } = require('../../.github/scripts/periodic.cjs');

const env = {
  SELIDIKI_API_URL: ' \r\nhttps://selidiki.example.test/\r\n  ',
  SELIDIKI_INTERNAL_API_KEY: ' synthetic-\r\nkey ',
};

test('sanitizes credentials, refuses redirects and retries only transient failures', async () => {
  const fetchImpl = jest.fn()
    .mockResolvedValueOnce(new Response('ignored', { status: 429, headers: { 'Retry-After': '7' } }))
    .mockRejectedValueOnce(new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } }))
    .mockResolvedValueOnce(new Response('ignored', { status: 503 }))
    .mockResolvedValueOnce(new Response('{"done":true}'));
  const delay = jest.fn();
  const request = createAutomationClient(env, { fetchImpl, delay });
  await expect(request('/run', { body: { mode: 'test' } })).resolves.toEqual({ done: true });
  expect(delay.mock.calls).toEqual([[7000], [15000], [30000]]);
  for (const [url, requestOptions] of fetchImpl.mock.calls) {
    expect(url.href).toBe('https://selidiki.example.test/run');
    expect(requestOptions).toMatchObject({ redirect: 'manual', headers: { 'x-internal-api-key': 'synthetic-key' } });
  }
});

test.each([302, 400, 401, 403, 500])('does not retry or surface the body of HTTP %s', async (status) => {
  const fetchImpl = jest.fn().mockResolvedValue(new Response('private synthetic body', { status }));
  const delay = jest.fn();
  const request = createAutomationClient(env, { fetchImpl, delay });
  await expect(request('/run')).rejects.toThrow(/^\/run: HTTP \d+ \(attempt 1\)$/);
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  expect(delay).not.toHaveBeenCalled();
});

test.each(['http://example.test', 'https://user:password@example.test', 'https://example.test/path'])('rejects an invalid HTTPS origin before fetch', (url) => {
  expect(() => createAutomationClient({ ...env, SELIDIKI_API_URL: url })).toThrow('Invalid SELIDIKI API HTTPS origin');
});

test('rate-limited PhishTank still allows curated sync without exposing the upstream body', async () => {
  const request = jest.fn().mockResolvedValueOnce({ sourcesSucceeded: 10, sourcesAttempted: 11,
    results: [{ source: 'phishtank', status: 'SKIPPED', errorMessage: 'HTTP 429 private synthetic body' }],
  }).mockResolvedValueOnce({ inserted: 1 });
  const lines = [];
  await expect(runSync({ request, lines })).resolves.toBe('PARTIAL');
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1][1].body.items.length).toBeGreaterThan(0);
  expect(lines.join('\n')).toContain('phishtank | SKIPPED (HTTP 429)');
  expect(lines.join('\n')).not.toContain('private synthetic body');
});

test('an all-feed failure still processes curated and fails the run', async () => {
  const request = jest.fn().mockResolvedValueOnce({ sourcesSucceeded: 0, sourcesAttempted: 11 }).mockResolvedValueOnce({});
  await expect(runSync({ request, lines: [] })).rejects.toThrow('No feed succeeded');
  expect(request).toHaveBeenCalledTimes(2);
});

test('dry sync validates seeds without doing any HTTP', async () => {
  const request = jest.fn();
  await expect(runSync({ request, lines: [], dryRun: true })).resolves.toBe('DRY_RUN');
  expect(request).not.toHaveBeenCalled();
});