import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const root = new URL('..', import.meta.url);
const sources = ['app', 'components', 'lib', 'public'];
const forbidden = new RegExp(`\\b${['PEN','IPU'].join('')}\\b|${['CONFIRMED','SCAMMER'].join('_')}`, 'gi');
const secret = ['SELIDIKI', 'INTERNAL', 'API', 'KEY'].join('_');
async function walk(path) {
  const entries = await readdir(path, { withFileTypes: true });
  return (await Promise.all(entries.map(entry => {
    const target = join(path, entry.name);
    return entry.isDirectory() ? walk(target) : [target];
  }))).flat();
}
import { fileURLToPath } from 'node:url';
const files = (await Promise.all(sources.map(path => walk(fileURLToPath(new URL(path, root)))))).flat()
  .filter(file => /\.(?:tsx?|jsx?|css|json|html|svg)$/.test(file));
const source = new Map(await Promise.all(files.map(async file => [file, await readFile(file, 'utf8')])));
let labels = 0;
let keyReferences = 0;
for (const [file, text] of source) {
  labels += [...text.matchAll(forbidden)].length;
  if (!file.endsWith(join('lib','proxy.ts')) || !/^import 'server-only';/.test(text)) keyReferences += text.split(secret).length - 1;
  keyReferences += [...text.matchAll(new RegExp(`NEXT_PUBLIC_[A-Z0-9_]*${secret}`, 'g'))].length;
}
const chunks = (await walk(fileURLToPath(new URL('.next/static', root)))).filter(file => file.endsWith('.js'));
let browserKeys = 0;
for (const file of chunks) {
  const content = await readFile(file, 'utf8');
  browserKeys += content.split(secret).length - 1;
  const canary = process.env.SELIDIKI_INTERNAL_API_KEY?.trim();
  if (canary && content.includes(canary)) browserKeys++;
}
console.log(`Frontend label matches: ${labels}`);
console.log(`Secret references outside server-only proxy or in NEXT_PUBLIC_*: ${keyReferences}`);
console.log(`Browser bundle secret matches: ${browserKeys} (${chunks.length} chunks)`);
assert.equal(labels + keyReferences + browserKeys, 0);