// Run from any directory with: node mobile/test/capture_v1_fixtures.cjs
const { mkdir, mkdtemp, readFile, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { randomBytes } = require('node:crypto');
const assert = require('node:assert/strict');
const request = require('supertest');
const jwt = require('jsonwebtoken');

async function main() {
  const temp = await mkdtemp(join(tmpdir(), 'selidiki-mobile-v1-'));
  Object.assign(process.env, {
    NODE_ENV: 'test', SQLITE_DB_PATH: join(temp, 'fixtures.sqlite'),
    JWT_SECRET: randomBytes(32).toString('hex'), ENTITY_HMAC_SECRET: randomBytes(32).toString('hex'),
  });
  const app = require('../../backend/server');
  const repositories = require('../../backend/repositories');
  const db = require('../../backend/db/knex');
  try {
    await repositories.ensureSchema();
    const token = jwt.sign({ uid: 'mobile-fixture-user', role: 'user' }, process.env.JWT_SECRET, { expiresIn: '5m' });
    const collection = JSON.parse(await readFile(resolve(__dirname, '../../docs/SELIDIKI_API_v1.postman_collection.json'), 'utf8'));
    const fixtures = [];
    for (const { request: item } of collection.item.find(folder => folder.name === 'Mobile MVP examples').item) {
      const path = item.url.raw.replace('{{baseUrl}}', '');
      const input = item.body ? JSON.parse(item.body.raw) : null;
      let req = request(app)[item.method.toLowerCase()](path);
      if (input) req = req.set('Authorization', `Bearer ${token}`).send(input);
      const response = await req;
      assert.equal(response.status, path === '/api/v1/reports' ? 201 : 200, path);
      fixtures.push({ path, request: input, response: response.body });
    }
    const folder = join(__dirname, 'fixtures');
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, 'v1_responses.json'), `${JSON.stringify(fixtures, null, 2)}\n`);
    console.log(`Captured ${fixtures.length} local v1 responses`);
  } finally {
    await new Promise(resolve => setImmediate(resolve));
    await db.raw('SELECT 1');
    await db.destroy();
    await rm(temp, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });