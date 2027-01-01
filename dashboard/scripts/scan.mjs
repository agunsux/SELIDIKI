import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const sources = ['app', 'components', 'lib'];
const forbidden = new RegExp(`\\b${['PEN', 'IPU'].join('')}\\b|${['CONFIRMED', 'SCAMMER'].join('_')}`, 'gi');
const secret = ['SELIDIKI', 'INTERNAL', 'API', 'KEY'].join('_');
// Only NEXT_PUBLIC_WA_BOT_NUMBER and NEXT_PUBLIC_TELEGRAM_BOT_USERNAME (public bot CTAs) are allowlisted.
const ALLOWED_PUBLIC_ENVS = new Set(['NEXT_PUBLIC_WA_BOT_NUMBER', 'NEXT_PUBLIC_TELEGRAM_BOT_USERNAME']);
const publicEnvPattern = /\bNEXT_PUBLIC_[A-Z0-9_]+\b/gi;
const canary = process.env[secret]?.trim();
const geminiCanary = process.env.GEMINI_API_KEY?.trim();
const geminiClient = /\bGEMINI_API_KEY\b|generativelanguage\.googleapis\.com|@google\/(?:generative-ai|genai)\b/i;

function findDisallowedPublicEnvs(text) {
  const matches = text.match(publicEnvPattern) || [];
  return [...new Set(matches.filter((name) => !ALLOWED_PUBLIC_ENVS.has(name.toUpperCase())))];
}

async function walk(path) {
  const entries = await readdir(path, { withFileTypes: true });
  return (await Promise.all(entries.map((entry) => {
    const target = join(path, entry.name);
    return entry.isDirectory() ? walk(target) : [target];
  }))).flat();
}

const appSources = (await Promise.all(sources.map((path) => walk(join(root, path))))).flat();
const publicAssets = await walk(join(root, 'public'));
const configAndEnv = (await readdir(root)).filter((name) => /^(?:next\.config\.|\.env(?:\.|$))/.test(name));
const files = [
  ...[...appSources, ...publicAssets].filter((file) => /\.(?:[cm]?[jt]sx?|css|json|html|svg)$/.test(file)),
  ...configAndEnv.map((name) => join(root, name)),
];

const publicEnvFiles = [];
let labels = 0;
let keyReferences = 0;
let geminiReferences = 0;

for (const file of files) {
  const text = await readFile(file, 'utf8');
  const path = relative(root, file);
  if (findDisallowedPublicEnvs(text).length > 0) publicEnvFiles.push(path);
  // Private names are valid in local env files and the documented example.
  if (path.startsWith('.env')) continue;
  if (geminiClient.test(text)) geminiReferences++;
  labels += [...text.matchAll(forbidden)].length;
  if (path !== join('lib', 'proxy.ts') || !/^import 'server-only';/.test(text)) {
    keyReferences += text.split(secret).length - 1;
  }
}

const staticAssets = await walk(join(root, '.next', 'static'));
assert(staticAssets.some((file) => file.endsWith('.js')), 'No browser JS chunks found; run the production build first');
const prerendered = (await walk(join(root, '.next', 'server', 'app')))
  .filter((file) => /\.(?:html|rsc|txt|body)$/.test(file));
const browserAssets = [...staticAssets, ...prerendered, ...publicAssets];
const browserLeaks = [];
for (const file of browserAssets) {
  const content = await readFile(file, 'utf8');
  if (
    content.includes(secret) ||
    findDisallowedPublicEnvs(content).length > 0 ||
    geminiClient.test(content) ||
    (canary && content.includes(canary)) ||
    (geminiCanary && content.includes(geminiCanary))
  ) {
    browserLeaks.push(relative(root, file));
  }
}

const publicEnvNames = Object.keys(process.env).filter(
  (name) => /^NEXT_PUBLIC_/i.test(name) && !ALLOWED_PUBLIC_ENVS.has(name.toUpperCase())
);

console.log(`Frontend label matches: ${labels}`);
console.log(`Private key references outside the server-only proxy: ${keyReferences}`);
console.log(`Gemini references in dashboard sources: ${geminiReferences}`);
console.log(`Disallowed NEXT_PUBLIC_* violations: ${publicEnvNames.length} environment variable(s), ${publicEnvFiles.length} file(s)`);
console.log(`Browser assets with secret or disallowed public env markers: ${browserLeaks.length} (${browserAssets.length} checked)`);
// Print only names and paths, never matched values or file contents.
for (const name of publicEnvNames) console.error(`Unexpected public environment variable: ${name}`);
for (const file of publicEnvFiles) console.error(`Disallowed public environment variable in: ${file}`);
for (const file of browserLeaks) console.error(`Browser asset failed leak check: ${file}`);
assert.equal(labels + keyReferences + geminiReferences + publicEnvNames.length + publicEnvFiles.length + browserLeaks.length, 0);
