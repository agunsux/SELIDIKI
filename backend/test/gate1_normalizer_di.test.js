// test/gate1_normalizer_di.test.js
/**
 * Gate 1 Verification Tests:
 *  - Strict DI layered boundaries (services -> repositories -> db; no direct DB in services/routes)
 *  - EntityNormalizer: Indonesian phone & bank/e-wallet normalization, edge cases, invalid 400s,
 *    deterministic HMAC-SHA256, production fail-fast secret check, maskedDisplay, log redaction
 */

const fs = require('fs');
const path = require('path');
const EntityNormalizer = require('../utils/entityNormalizer');
const repositories = require('../repositories');
const defaultKnex = require('../db/knex');

describe('Gate 1 — Dependency Injection & EntityNormalizer', () => {
  afterAll(async () => {
    await defaultKnex.destroy().catch(() => {});
  });
  describe('1.1 Layered Boundary Verification', () => {
    const backendRoot = path.resolve(__dirname, '..');

    function listJsFiles(dir) {
      if (!fs.existsSync(dir)) return [];
      const out = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...listJsFiles(full));
        else if (entry.name.endsWith('.js')) out.push(full);
      }
      return out;
    }

    test('repositories/index.js exports all repository singletons', () => {
      expect(repositories.entityRepo).toBeDefined();
      expect(repositories.communityReportRepo).toBeDefined();
      expect(repositories.disputeRepo).toBeDefined();
      expect(repositories.merchantRepo).toBeDefined();
      expect(repositories.intelligenceCollectorRepo).toBeDefined();
      expect(repositories.bankValidationCacheRepo).toBeDefined();
      expect(repositories.moderationAuditRepo).toBeDefined();
      expect(repositories.phoneRepo).toBeDefined();
      expect(repositories.bankAccountRepo).toBeDefined();
      expect(repositories.reportRepo).toBeDefined();
    });

    test('backend/services/ contains zero direct DB driver imports', () => {
      const pattern = /require\s*\([^)]*(sqlite|database|\.db|pg|sequelize|prisma|firestore|knex|utils\/db)[^)]*\)/;
      const files = listJsFiles(path.join(backendRoot, 'services'));
      const violations = [];
      for (const f of files) {
        const content = fs.readFileSync(f, 'utf8');
        if (pattern.test(content)) violations.push(path.relative(backendRoot, f));
      }
      expect(violations).toEqual([]);
    });

    test('backend/routes/ contains zero direct repository or DB imports', () => {
      const pattern = /require\s*\([^)]*(repositories|repository|sqlite|database|\.db|pg|firestore|knex|utils\/db)[^)]*\)/;
      const files = listJsFiles(path.join(backendRoot, 'routes'));
      const violations = [];
      for (const f of files) {
        const content = fs.readFileSync(f, 'utf8');
        if (pattern.test(content)) violations.push(path.relative(backendRoot, f));
      }
      expect(violations).toEqual([]);
    });
  });

  describe('1.2 EntityNormalizer — Indonesian Phone Numbers', () => {
    const originalSecret = process.env.ENTITY_HMAC_SECRET;

    beforeAll(() => {
      process.env.ENTITY_HMAC_SECRET = 'test-hmac-secret-gate1';
    });

    afterAll(() => {
      if (originalSecret === undefined) delete process.env.ENTITY_HMAC_SECRET;
      else process.env.ENTITY_HMAC_SECRET = originalSecret;
    });

    test('normalizes 08..., 628..., +628... with spaces/dashes/dots/parens to identical +628... and HMAC', () => {
      const variants = [
        '08123456789',
        '0812-3456-789',
        '0812 3456 789',
        '(0812).3456.789',
        '628123456789',
        '+62 812-3456-789',
        '+628123456789',
      ];

      const results = variants.map((v) => EntityNormalizer.normalizePhone(v));
      const firstHash = results[0].lookupHash;

      for (const r of results) {
        expect(r.type).toBe('PHONE');
        expect(r.canonical).toBe('+628123456789');
        expect(r.bankCode).toBeNull();
        expect(r.lookupHash).toBe(firstHash);
        expect(r.lookupHash).toMatch(/^[a-f0-9]{64}$/);
        expect(r.maskedDisplay).toBe('+62812****6789');
      }
    });

    test('supports Indonesian landline numbers (e.g., Jakarta 021)', () => {
      const a = EntityNormalizer.normalizePhone('021-5790-1234');
      const b = EntityNormalizer.normalizePhone('+62 (21) 5790.1234');
      expect(a.canonical).toBe('+622157901234');
      expect(b.canonical).toBe('+622157901234');
      expect(a.lookupHash).toBe(b.lookupHash);
      expect(a.maskedDisplay).toBe('+62215****1234');
    });

    test('rejects malformed, too-short, too-long, or non-Indonesian numbers with HTTP 400', () => {
      const invalidInputs = [
        '',
        '   ',
        null,
        1234567890,
        '081234',                  // too short
        '081234567890123456',      // too long
        '+14155552671',            // US number
        '+6208123456789',          // redundant 0 after +62
        '0812abc6789',             // letters
        '8123456789',              // missing 0 / 62 / +62
        '0112345678',              // invalid prefix
      ];

      for (const bad of invalidInputs) {
        try {
          EntityNormalizer.normalizePhone(bad);
          throw new Error(`Expected validation failure for: ${String(bad)}`);
        } catch (err) {
          expect(err.statusCode).toBe(400);
          expect(err.code).toBe('INVALID_PHONE');
        }
      }
    });
  });

  describe('1.3 EntityNormalizer — Bank & E-Wallet Accounts', () => {
    beforeAll(() => {
      process.env.ENTITY_HMAC_SECRET = 'test-hmac-secret-gate1';
    });

    test('normalizes BCA and DANA accounts in all formats to BANK_CODE:ACCOUNT_NUMBER', () => {
      const bcaVariants = [
        EntityNormalizer.normalizeBankAccount('BCA:1234567890'),
        EntityNormalizer.normalizeBankAccount('bca 1234-5678-90'),
        EntityNormalizer.normalizeBankAccount('1234-5678-90', 'bca'),
        EntityNormalizer.normalizeBankAccount('Bank BCA 1234.5678.90'),
        EntityNormalizer.normalizeBankAccount('BCA1234567890'),
      ];

      for (const r of bcaVariants) {
        expect(r.type).toBe('BANK_ACCOUNT');
        expect(r.bankCode).toBe('BCA');
        expect(r.canonical).toBe('BCA:1234567890');
        expect(r.maskedDisplay).toBe('BCA ****7890');
        expect(r.lookupHash).toBe(bcaVariants[0].lookupHash);
      }

      const dana1 = EntityNormalizer.normalizeBankAccount('DANA:08123456789');
      const dana2 = EntityNormalizer.normalizeBankAccount('dana-0812-3456-789');
      const dana3 = EntityNormalizer.normalizeBankAccount('0812 3456 789', 'DANA');

      expect(dana1.canonical).toBe('DANA:08123456789');
      expect(dana1.maskedDisplay).toBe('DANA ****6789');
      expect(dana1.lookupHash).toBe(dana2.lookupHash);
      expect(dana1.lookupHash).toBe(dana3.lookupHash);
    });

    test('rejects invalid bank accounts with HTTP 400', () => {
      const invalidCases = [
        ['', 'BCA'],
        ['12345', 'BCA'],                   // too short (< 6)
        ['123456789012345678901', 'BCA'],   // too long (> 20)
        ['1234ABC789', 'BCA'],              // non-numeric
        ['1234567890', null],               // missing bank code
        ['BRI:1234567890', 'BCA'],          // mismatched bank code
        ['1234567890', '1'],                // invalid bank code
      ];

      for (const [val, bank] of invalidCases) {
        try {
          EntityNormalizer.normalizeBankAccount(val, bank);
          throw new Error(`Expected validation failure for: ${val} / ${bank}`);
        } catch (err) {
          expect(err.statusCode).toBe(400);
        }
      }
    });
  });

  describe('1.4 Deterministic HMAC, Production Fail-Fast & Log Redaction', () => {
    const origNodeEnv = process.env.NODE_ENV;
    const origSecret = process.env.ENTITY_HMAC_SECRET;

    afterEach(() => {
      process.env.NODE_ENV = origNodeEnv;
      if (origSecret === undefined) delete process.env.ENTITY_HMAC_SECRET;
      else process.env.ENTITY_HMAC_SECRET = origSecret;
    });

    test('produces different hashes for different secrets and deterministic hash for same secret', () => {
      process.env.ENTITY_HMAC_SECRET = 'secret-alpha';
      const h1 = EntityNormalizer.computeLookupHash('+628123456789');
      const h2 = EntityNormalizer.computeLookupHash('+628123456789');
      expect(h1).toBe(h2);

      process.env.ENTITY_HMAC_SECRET = 'secret-beta';
      const h3 = EntityNormalizer.computeLookupHash('+628123456789');
      expect(h3).not.toBe(h1);
    });

    test('fails fast in production when ENTITY_HMAC_SECRET is missing', () => {
      process.env.NODE_ENV = 'production';
      delete process.env.ENTITY_HMAC_SECRET;

      expect(() => EntityNormalizer.normalizePhone('08123456789')).toThrow(
        /ENTITY_HMAC_SECRET/
      );
    });

    test('redactForLogs masks raw PII fields and embedded numbers', () => {
      const safe = EntityNormalizer.redactForLogs({
        phone: '081234567890',
        accountNumber: '1234567890',
        note: 'Transfer ke 081234567890 rekening 1234567890',
        maskedDisplay: '+62812****7890',
      });

      expect(safe.phone).toBe('[REDACTED]');
      expect(safe.accountNumber).toBe('[REDACTED]');
      expect(safe.note).not.toContain('081234567890');
      expect(safe.note).not.toContain('1234567890');
      expect(safe.maskedDisplay).toBe('+62812****7890');
    });
  });
});
