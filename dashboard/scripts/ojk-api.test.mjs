import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const source = await readFile(new URL('../lib/ojk-api.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;

function load(fetch, apiKey = '') {
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    require: (name) => {
      if (name === 'react') return { cache: (fn) => fn };
      if (name === './proxy') return { internalApiKey: () => apiKey || undefined };
      return {};
    },
    fetch, URL, URLSearchParams, AbortSignal, process, Date, Promise, Error,
  });
  return exports;
}

const item = (slug, category = 'pinjol_ilegal') => ({ slug, name: slug, category });
const json = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data });
const catalog = (items, total = items.length) => ({ items, total, authority: 'OJK', referenceUrl: '', verificationChannels: '', curatedRelease: '' });

test('shares one catalog request across concurrent slugs and directory reads, forwarding internal key', async () => {
  const seenHeaders = [];
  let calls = 0;
  const api = load(async (_url, init) => {
    calls++;
    seenHeaders.push(init?.headers);
    await new Promise((resolve) => setTimeout(resolve, 5));
    return json(catalog([item('one'), item('two'), item('three')]));
  }, 'internal-secret-test');
  const [one, two, dir] = await Promise.all([api.readOjkEntity('one'), api.readOjkEntity('two'), api.readOjkDirectory({ limit: 500 })]);
  assert.equal(one.entity.slug, 'one');
  assert.equal(two.entity.slug, 'two');
  assert.equal(dir.items.length, 3);
  assert.deepEqual(Array.from(one.related, (x) => x.slug), ['two', 'three']);
  assert.deepEqual(Array.from(two.related, (x) => x.slug), ['three', 'one']);
  assert.equal(await api.readOjkEntity('missing'), null);
  assert.equal(calls, 1);
  assert.equal(seenHeaders[0]['x-internal-api-key'], 'internal-secret-test');
});

test('temporary errors are not cached or mistaken for 404', async () => {
  let calls = 0;
  const api = load(async () => ++calls === 1 ? json({}, 429) : json(catalog([item('one')])));
  await assert.rejects(api.readOjkEntity('one'), /unavailable \(429\)/);
  assert.equal((await api.readOjkEntity('one')).entity.slug, 'one');
  assert.equal(calls, 2);
});

test('an incomplete catalog falls back to the detail endpoint', async () => {
  const api = load(async (url) => String(url).includes('?') ? json(catalog([item('one')], 2)) : json({ entity: item('two'), related: [] }));
  assert.equal((await api.readOjkEntity('two')).entity.slug, 'two');
  const missing = load(async (url) => String(url).includes('?') ? json(catalog([item('one')], 2)) : json({}, 404));
  assert.equal(await missing.readOjkEntity('missing'), null);
});
