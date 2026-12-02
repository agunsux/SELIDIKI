// services/openApiService.js
/**
 * OpenApiService — Serves the read-only SELIDIKI OpenAPI 3.1.0 JSON specification
 * without depending on devDependencies in production Docker images.
 */
const fs = require('fs');
const path = require('path');

let cachedSpec = null;

class OpenApiService {
  static getSpec() {
    if (cachedSpec) return cachedSpec;

    const bundledJsonPath = path.resolve(__dirname, '../docs/openapi.v1.json');
    if (fs.existsSync(bundledJsonPath)) {
      cachedSpec = JSON.parse(fs.readFileSync(bundledJsonPath, 'utf8'));
      return cachedSpec;
    }

    const yamlPath = path.resolve(__dirname, '../../docs/openapi.v1.yaml');
    const yaml = require('js-yaml');
    cachedSpec = yaml.load(fs.readFileSync(yamlPath, 'utf8'));
    return cachedSpec;
  }
}

module.exports = OpenApiService;
