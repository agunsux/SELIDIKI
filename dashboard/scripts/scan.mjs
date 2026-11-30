import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const sources = ['app', 'components', 'lib'];
const forbidden = new RegExp(`\\b${['PEN','IPU'].join('')}\\b|${['CONFIRMED','SCAMMER'].join('_')}`, 'gi');
const secret = ['SELIDIKI', 'INTERNAL', 'API', 'KEY'].join('_');
// The dashboard currently needs no public build-time variables. Require an
// explicit policy change before exposing one, rather than guessing from names.
const publicEnv = /\bNEXT_PUBLIC_[A-Z0-9_]+\b/i;
const canary = process.env[secret]?.trim();

async function walk(path) {
  const entries = await readdir(path, { withFileTypes: true });
  return (await Promise.all(entries.map(entry => {
    const target = join(path, entry.name);
    return entry.isDirectory() ? walk(target) : [target];
  }))).flat();
}

const appSources = (await Promise.all(sources.map(path => walk(join(root, path))))).flat();
const publicAssets = await walk(join(root, 'public'));
const configAndEnv = (await readdir(root)).filter(name => /^(?:next\.config\.|\.env(?:\.|$))/.test(name));
const files = [...[...appSources, ...publicAssets].filter(file => /\.(?:[cm]?[jt]sx?|css|json|html|svg)$/.test(file)),
  ...configAndEnv.map(name => join(root, name))];
const publicEnvFiles = [];
let labels = 0;
let keyReferences = 0;
for (const file of files) {
  const text = await readFile(file, 'utf8');
  const path = relative(root, file);
  if (publicEnv.test(text)) publicEnvFiles.push(path);
  // Private names are valid in local env files and the documented example.
  if (path.startsWith('.env')) continue;
  labels += [...text.matchAll(forbidden)].length;
  if (path !== join('lib', 'proxy.ts') || !/^import 'server-only';/.test(text)) {
    keyReferences += text.split(secret).length - 1;
  }
}

const staticAssets = await walk(join(root, '.next', 'static'));
assert(staticAssets.some(file => file.endsWith('.js')), 'No browser JS chunks found; run the production build first');
const prerendered = (await walk(join(root, '.next', 'server', 'app')))
  .filter(file => /\.(?:html|rsc|txt|body)$/.test(file));
const browserAssets = [...staticAssets, ...prerendered, ...publicAssets];
const browserLeaks = [];
for (const file of browserAssets) {
  const content = await readFile(file, 'utf8');
  if (content.includes(secret) || publicEnv.test(content) || (canary && content.includes(canary))) {
    browserLeaks.push(relative(root, file));
  }
}

const publicEnvNames = Object.keys(process.env).filter(name => publicEnv.test(name));
console.log(`Frontend label matches: ${labels}`);
console.log(`Private key references outside the server-only proxy: ${keyReferences}`);
console.log(`NEXT_PUBLIC_* violations: ${publicEnvNames.length} environment variable(s), ${publicEnvFiles.length} file(s)`);
console.log(`Browser assets with secret or public env markers: ${browserLeaks.length} (${browserAssets.length} checked)`);
// Print only names and paths, never matched values or file contents.
for (const name of publicEnvNames) console.error(`Unexpected public environment variable: ${name}`);
for (const file of publicEnvFiles) console.error(`Public environment variable in: ${file}`);
for (const file of browserLeaks) console.error(`Browser asset failed leak check: ${file}`);
assert.equal(labels + keyReferences + publicEnvNames.length + publicEnvFiles.length + browserLeaks.length, 0);