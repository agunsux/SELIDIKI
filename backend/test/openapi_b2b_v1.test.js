// test/openapi_b2b_v1.test.js
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const request = require('supertest');
const app = require('../server');
const defaultKnex = require('../db/knex');

describe('Phase 2 — OpenAPI 3.1 Spec, GET /api/v1/openapi.json & Postman Collection', () => {
  afterAll(async () => {
    await defaultKnex.destroy().catch(() => {});
  });

  test('docs/openapi.v1.yaml stays in sync with bundled JSON and is served at GET /api/v1/openapi.json', async () => {
    const yamlPath = path.resolve(__dirname, '../../docs/openapi.v1.yaml');
    const jsonPath = path.resolve(__dirname, '../docs/openapi.v1.json');
    const parsedYaml = yaml.load(fs.readFileSync(yamlPath, 'utf8'));
    const bundledJson = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

    expect(parsedYaml.openapi).toBe('3.1.0');
    expect(bundledJson).toEqual(parsedYaml);

    const res = await request(app).get('/api/v1/openapi.json');
    expect(res.headers['cache-control']).toBe('public, max-age=300');
    expect(res.status).toBe(200);
    expect(res.type).toBe('application/json');
    expect(res.body.openapi).toBe('3.1.0');
    expect(res.body.paths['/api/v1/entity/check']).toBeDefined();
    expect(res.body.paths['/api/v1/scam/analyze']).toBeDefined();
    expect(res.body.paths['/api/v1/admin/api-keys']).toBeDefined();
    expect(res.body.paths['/api/v1/admin/metrics']).toBeDefined();
    expect(res.body.paths['/api/v1/openapi.json']).toBeDefined();
    expect(res.body.components.headers.QuotaLimit).toBeDefined();
    expect(res.body.components.headers.QuotaRemaining).toBeDefined();
    expect(res.body.components.headers.QuotaReset).toBeDefined();
  });

  test('docs/SELIDIKI_API_v1.postman_collection.json is valid and includes required variables', () => {
    const postmanPath = path.resolve(__dirname, '../../docs/SELIDIKI_API_v1.postman_collection.json');
    const collection = JSON.parse(fs.readFileSync(postmanPath, 'utf8'));
    const varKeys = collection.variable.map((v) => v.key);
    expect(varKeys).toEqual(expect.arrayContaining(['baseUrl', 'apiKey', 'adminJwt']));
    expect(Array.isArray(collection.item)).toBe(true);
    expect(collection.item.length).toBeGreaterThanOrEqual(4);
  });
});
