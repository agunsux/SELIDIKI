// test/seed_validator.test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { validateSeedFile } = require('../scripts/validateSeedFile');

describe('Phase 4 — Curated Seed Template & Dry-Run Validator', () => {
  let tempDir;

  beforeAll(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'selidiki-seed-val-'));
  });

  afterAll(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  test('passes on backend/seeds/curated_template.csv with 0 errors and CLI exit 0', () => {
    const csvPath = path.resolve(__dirname, '../seeds/curated_template.csv');
    const report = validateSeedFile(csvPath);
    expect(report.totalRows).toBe(5);
    expect(report.validRows).toBe(5);
    expect(report.errorRows).toBe(0);
    expect(report.errors).toEqual([]);

    const cli = spawnSync(
      process.execPath,
      [path.resolve(__dirname, '../scripts/validateSeedFile.js'), '--file', csvPath],
      { encoding: 'utf8' }
    );
    expect(cli.status).toBe(0);
    expect(cli.stdout).toMatch(/validRows\s*:\s*5/);
    expect(cli.stdout).toMatch(/errorRows\s*:\s*0/);
  });

  test('passes on backend/seeds/demo_cases.json with 0 errors', () => {
    const jsonPath = path.resolve(__dirname, '../seeds/demo_cases.json');
    const report = validateSeedFile(jsonPath);
    expect(report.totalRows).toBe(25);
    expect(report.validRows).toBe(25);
    expect(report.errorRows).toBe(0);
  });

  test('reports physical CSV lines after blank lines and multiline fields', () => {
    const file = path.join(tempDir, 'lines.csv');
    fs.writeFileSync(file, [
      'id,phone,bankCode,account,category,province,description', '',
      'case-1,+6281100000001,,,phishing,DKI Jakarta,"Baris pertama',
      'baris kedua"', 'case-2,12345,,,phishing,DKI Jakarta,Contoh',
    ].join('\r\n'));
    const result = validateSeedFile(file);
    expect(result.validRows).toBe(1);
    expect(result.errors).toEqual([expect.objectContaining({ rowNumber: 5, field: 'phone' })]);
  });

  test('fails with exact row diagnostics on malformed phone, duplicate id, invalid province/bank, and prohibited definitive wording', () => {
    const forbiddenWord = ['PEN', 'IPU'].join('');
    const forbiddenTag = ['CONFIRMED', 'SCAMMER'].join('_');
    const badCsv = [
      'id,phone,bankCode,account,category,province,description',
      'row-ok,+6281100000010,BCA,0000000010,dp_scam,DKI Jakarta,"Deskripsi faktual valid."',
      'row-bad-phone,12345,BCA,0000000011,dp_scam,DKI Jakarta,"Nomor HP tidak valid."',
      `row-bad-word,+6281100000012,BRI,000000000000012,phishing,Jawa Barat,"Kontak ini adalah ${forbiddenWord} (${forbiddenTag})."`,
      'row-ok,+6281100000013,UNKNOWNBANK,0000000013,phishing,Atlantis,"ID duplikat, bank tidak dikenal, provinsi tidak valid."',
    ].join('\n');

    const badFile = path.join(tempDir, 'bad.csv');
    fs.writeFileSync(badFile, badCsv, 'utf8');

    const report = validateSeedFile(badFile);
    expect(report.totalRows).toBe(4);
    expect(report.validRows).toBe(1);
    expect(report.errorRows).toBe(3);

    expect(report.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ rowNumber: 3, field: 'phone' }),
        expect.objectContaining({ rowNumber: 4, field: 'description' }),
        expect.objectContaining({ rowNumber: 5, field: 'id' }),
        expect.objectContaining({ rowNumber: 5, field: 'bankCode' }),
        expect.objectContaining({ rowNumber: 5, field: 'province' }),
      ])
    );

    const cli = spawnSync(
      process.execPath,
      [path.resolve(__dirname, '../scripts/validateSeedFile.js'), '--file', badFile],
      { encoding: 'utf8' }
    );
    expect(cli.status).toBe(1);
    expect(cli.stderr).toMatch(/ERROR \[row 3\] \(phone\)/);
    expect(cli.stderr).toMatch(/ERROR \[row 4\] \(description\)/);
    expect(cli.stderr).toMatch(/ERROR \[row 5\] \(id\)/);
  });
});
