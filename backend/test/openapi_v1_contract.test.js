const { readFileSync } = require('node:fs');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { resolve } = require('node:path');
const { randomBytes } = require('node:crypto');
const Ajv = require('ajv');
const yaml = require('js-yaml');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../server');
const knex = require('../db/knex');
const repos = require('../repositories');
const health = require('../services/productionHealthService');

const docs = resolve(__dirname, '../../docs');
const spec = yaml.load(readFileSync(resolve(docs, 'openapi.v1.yaml'), 'utf8'));
const collection = JSON.parse(readFileSync(resolve(docs, 'SELIDIKI_API_v1.postman_collection.json'), 'utf8'));
const items = collection.item.find(folder => folder.name === 'Mobile MVP examples').item;
// These Schema Objects use a subset shared by JSON Schema 2020-12 and draft-07.
const ajv = new Ajv({ allErrors: true });
const schemaId = 'https://selidiki.invalid/schema/flutter-mvp-v1';
ajv.addSchema({ components: { schemas: spec.components.schemas } }, schemaId);
const resolveRef = node => node.$ref ? node.$ref.slice(2).split('/').reduce((obj, key) => obj[key], spec) : node;
const localRefs = node => JSON.parse(JSON.stringify(node), (key, value) => key === '$ref' ? schemaId + value : value);
const validators = new Map();

function validate(schema, value) {
  if (!validators.has(schema)) validators.set(schema, ajv.compile(localRefs(schema)));
  const check = validators.get(schema);
  if (!check(value)) throw new Error(ajv.errorsText(check.errors));
}

function contract(method, path, response, status) {
  expect(response.status).toBe(status);
  expect(response.type).toBe('application/json');
  const entry = spec.paths[path][method].responses[status];
  expect(entry).toBeDefined();
  validate(resolveRef(entry).content['application/json'].schema, response.body);
  if (response.body.statusCode !== undefined) expect(response.body.statusCode).toBe(status);
}

const scan = '/api/v1/scam/analyze';
const entity = '/api/v1/entity/check';
const reports = '/api/v1/reports';
const example = (path, name) => spec.paths[path].post.requestBody.content['application/json'].examples[name].value;
const pilotKey = randomBytes(24).toString('hex');
let db;
let temp;
let token;
let env;

beforeAll(async () => {
  env = { ...process.env };
  process.env.JWT_SECRET = randomBytes(32).toString('hex');
  process.env.ENTITY_HMAC_SECRET = randomBytes(32).toString('hex');
  process.env.PILOT_API_KEYS = pilotKey;
  process.env.SCAM_ANALYZE_RATE_LIMIT_MAX = '60';
  process.env.API_RATE_LIMIT_MAX = '200';
  token = jwt.sign({ uid: 'openapi-contract-user', role: 'user' }, process.env.JWT_SECRET, { expiresIn: '5m' });
  temp = await mkdtemp(resolve(tmpdir(), 'selidiki-openapi-'));
  db = knex.createKnexInstance(resolve(temp, 'contract.sqlite'));
  repos.setDatabase(db);
  await repos.ensureSchema();
});

afterAll(async () => {
  await new Promise(resolve => setImmediate(resolve));
  // Drain fire-and-forget lookup and analysis telemetry before closing the pool.
  await db?.raw('SELECT 1');
  repos.setDatabase(null);
  await db?.destroy();
  await knex.destroy();
  if (temp) await rm(temp, { recursive: true, force: true });
  for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key];
  Object.assign(process.env, env);
});

test('Postman requests are valid OpenAPI examples and return the documented responses', async () => {
  expect(spec.openapi).toBe('3.1.0');
  expect(collection.variable.find(v => v.key === 'baseUrl').value).toBe('http://localhost:3000');
  const seen = new Set();
  for (const { request: item, name } of items) {
    const method = item.method.toLowerCase();
    const path = item.url.raw.replace(/^\{\{baseUrl\}\}/, '');
    const operation = spec.paths[path][method];
    seen.add(`${method} ${path}`);
    let req = request(app)[method](path);
    const scheme = { bearer: 'UserJwt', apikey: 'ApiKeyAuth' }[item.auth.type];
    if (scheme) {
      expect(operation.security).toContainEqual({ [scheme]: [] });
      req = scheme === 'UserJwt' ? req.set('Authorization', `Bearer ${token}`) : req.set('X-API-Key', pilotKey);
    } else expect(operation.security).toEqual([]);
    if (item.body) {
      const body = JSON.parse(item.body.raw);
      const input = operation.requestBody.content['application/json'];
      expect(Object.values(input.examples).map(e => e.value)).toContainEqual(body);
      validate(input.schema, body);
      req = req.send(body);
    }
    try { contract(method, path, await req, path === reports ? 201 : 200); }
    catch (error) { throw new Error(`${name}: ${error.message}`, { cause: error }); }
  }
  expect(seen).toEqual(new Set([`get /health`, `post ${scan}`, `post ${entity}`, `post ${reports}`]));
  expect(items).toHaveLength(5);
});

test('representative auth, validation, duplicate, throttling and readiness errors match the spec', async () => {
  const report = { ...example(reports, 'phishingReport'), value: '+6281100000002' };
  const submit = body => request(app).post(reports).set('Authorization', `Bearer ${token}`).send(body);
  contract('post', reports, await request(app).post(reports).set('X-API-Key', pilotKey).send(report), 401);
  contract('post', reports, await submit({ ...report, category: 'unsupported' }), 422);
  contract('post', reports, await submit(report), 201);
  contract('post', reports, await submit(report), 409);
  contract('post', entity, await request(app).post(entity).set('X-API-Key', pilotKey).send({ type: 'PHONE', value: 'bad' }), 400);
  const analyze = body => request(app).post(scan).set('X-API-Key', pilotKey).send(body);
  contract('post', scan, await analyze({ text: 'x'.repeat(10001) }), 422);
  contract('post', scan, await request(app).post(scan).set('Content-Type', 'application/json').send('{'), 400);

  const probe = jest.spyOn(health, 'getHealth').mockRejectedValueOnce(new Error('probe unavailable'));
  try { contract('get', '/health', await request(app).get('/health'), 503); }
  finally { probe.mockRestore(); }

  const memoryDb = knex.createKnexInstance(':memory:');
  try {
    await db.raw('SELECT 1');
    repos.setDatabase(memoryDb);
    contract('get', '/health', await request(app).get('/health'), 503);
  } finally {
    repos.setDatabase(db);
    await memoryDb.destroy();
  }

  process.env.SCAM_ANALYZE_RATE_LIMIT_MAX = '1';
  try { contract('post', scan, await analyze(example(scan, 'phishingOtp')), 429); }
  finally { process.env.SCAM_ANALYZE_RATE_LIMIT_MAX = '60'; }
});