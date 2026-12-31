import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

// Transpile dashboard/lib/qris-parser.ts in-memory with TypeScript compiler API
const srcUrl = new URL('../lib/qris-parser.ts', import.meta.url);
const tsSource = await readFile(srcUrl, 'utf8');
const transpiled = ts.transpileModule(tsSource, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;

const modUrl = `data:text/javascript;base64,${Buffer.from(transpiled, 'utf8').toString('base64')}`;
const {
  computeCrc16CcittFalse,
  parseQrisPayload,
  inspectQrPayload,
  formatQrisAmount,
} = await import(modUrl);

function tlv(tag, value) {
  const str = String(value);
  return `${tag}${String(str.length).padStart(2, '0')}${str}`;
}

function buildQris({ initiation = '11', name = 'WARUNG KOPI NUSANTARA', city = 'BANDUNG', nmid = 'ID1020030040056', amount = null }) {
  const tag51 = tlv('51', tlv('00', 'ID.CO.QRIS.WWW') + tlv('02', nmid) + tlv('03', 'UMI'));
  const parts = [
    tlv('00', '01'),
    tlv('01', initiation),
    tag51,
    tlv('52', '5814'),
    tlv('53', '360'),
    ...(amount ? [tlv('54', amount)] : []),
    tlv('58', 'ID'),
    tlv('59', name),
    tlv('60', city),
    tlv('61', '40115'),
  ];
  const body = parts.join('') + '6304';
  return body + computeCrc16CcittFalse(body);
}

// 1. Valid static QRIS payload
const staticPayload = buildQris({ initiation: '11' });
const parsedStatic = parseQrisPayload(staticPayload);
assert(parsedStatic !== null, 'Static QRIS should parse');
assert.equal(parsedStatic.crcValid, true, 'CRC-16 should be valid');
assert.equal(parsedStatic.qrisType, 'STATIS');
assert.equal(parsedStatic.merchantName, 'WARUNG KOPI NUSANTARA');
assert.equal(parsedStatic.merchantCity, 'BANDUNG');
assert.equal(parsedStatic.nmid, 'ID1020030040056');
assert.equal(parsedStatic.currencyCode, '360');
assert.equal(parsedStatic.countryCode, 'ID');
assert.equal(parsedStatic.warnings.length, 0);

// 2. Valid dynamic QRIS payload with amount
const dynamicPayload = buildQris({ initiation: '12', amount: '75000', name: 'TOKO GADGET ASLI', city: 'JAKARTA' });
const parsedDynamic = inspectQrPayload(dynamicPayload);
assert.equal(parsedDynamic.kind, 'qris');
assert.equal(parsedDynamic.qris.crcValid, true);
assert.equal(parsedDynamic.qris.qrisType, 'DINAMIS');
assert.equal(parsedDynamic.qris.amount, '75000');
assert.match(formatQrisAmount(parsedDynamic.qris.amount), /75\.000/);

// 3. Tampered QRIS payload (merchant name swapped same length without updating CRC)
const tamperedPayload = staticPayload.replace('WARUNG KOPI NUSANTARA', 'WARUNG KOPX NUSANTARA');
const parsedTampered = parseQrisPayload(tamperedPayload);
assert(parsedTampered !== null, 'Tampered QRIS should still parse for inspection');
assert.equal(parsedTampered.crcValid, false, 'CRC-16 must fail for tampered QRIS');
assert.equal(parsedTampered.merchantName, 'WARUNG KOPX NUSANTARA');
assert(parsedTampered.warnings.some((w) => /CRC-16/i.test(w)), 'Should include CRC-16 warning');

// 4. QR URL vs plain text separation
const urlInspection = inspectQrPayload('https://dana-kaget-klaim.xyz/promo');
assert.equal(urlInspection.kind, 'url');
assert.equal(urlInspection.url, 'https://dana-kaget-klaim.xyz/promo');

const bareDomainInspection = inspectQrPayload('cek-hadiah-resmi.top/login');
assert.equal(bareDomainInspection.kind, 'url');
assert.equal(bareDomainInspection.url, 'https://cek-hadiah-resmi.top/login');

const textInspection = inspectQrPayload('Hubungi 081234567890 untuk info lebih lanjut');
assert.equal(textInspection.kind, 'text');

console.log('QRIS parser unit tests passed: 4/4 scenarios (static, dynamic, tampered CRC, URL/text split).');
