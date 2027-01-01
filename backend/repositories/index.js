// repositories/index.js
/**
 * Single Repository Entry Point — SELIDIKI Backend
 *
 * Enforces strict layered boundaries:
 *   routes -> services -> repositories -> database
 *
 * Swapping SQLite to Supabase PostgreSQL later requires touching ONLY backend/repositories/.
 */

// ── Hardened SQLite/Knex Domain Repositories ─────────────────────────
const sqliteDb = require('./sqliteDb');
const entityRepo = require('./EntityRepository');
const communityReportRepo = require('./CommunityReportRepository');
const disputeRepo = require('./DisputeRepository');
const merchantRepo = require('./MerchantRepository');
const intelligenceCollectorRepo = require('./IntelligenceCollectorRepository');
const bankValidationCacheRepo = require('./BankValidationCacheRepository');
const moderationAuditRepo = require('./ModerationAuditRepository');
const apiKeyRepo = require('./ApiKeyRepository');
const botRepo = require('./BotRepository');
const quotaGuardRepo = require('./QuotaGuardRepository');
const waitlistRepo = require('./WaitlistRepository');
const radarRepo = require('./RadarRepository');
const threatIntelRepo = require('./ThreatIntelRepository');
const socialSignalRepo = require('./SocialSignalRepository');
const blogRepo = require('./BlogRepository');
const authRepo = require('./AuthRepository');
const scamDirectoryRepo = require('./ScamDirectoryRepository');

// ── Preserved Unified / Multi-Provider Repositories ──────────────────
const phoneRepo = require('./PhoneRepository');
const bankAccountRepo = require('./BankAccountRepository');
const reportRepo = require('./ReportRepository');
const historyRepo = require('./HistoryRepository');
const userRepo = require('./UserRepository');
const fraudEntityRepo = require('./firestore/FraudEntityRepository');
const fraudReportRepo = require('./firestore/FraudReportRepository');
const lookupLogRepo = require('./firestore/LookupLogRepository');
const urlRepo = require('./firestore/UrlRepository');

module.exports = {
  // Hardened domain repositories
  entityRepo,
  communityReportRepo,
  disputeRepo,
  merchantRepo,
  intelligenceCollectorRepo,
  bankValidationCacheRepo,
  moderationAuditRepo,
  apiKeyRepo,
  botRepo,
  quotaGuardRepo,
  waitlistRepo,
  radarRepo,
  threatIntelRepo,
  socialSignalRepo,
  verifiedEntityRepo: require('./VerifiedEntityRepository'),
  liveUrlVerifierRepo: require('./LiveUrlVerifierRepository'),
  blogRepo,
  authRepo,
  verifiedSellerRepo: require('./VerifiedSellerRepository'),
  scamDirectoryRepo,

  // Preserved legacy/unified repositories
  phoneRepo,
  bankAccountRepo,
  reportRepo,
  historyRepo,
  userRepo,
  fraudEntityRepo,
  fraudReportRepo,
  lookupLogRepo,
  urlRepo,

  // Lifecycle / testing hooks (encapsulated inside repositories/)
  ensureSchema: options => sqliteDb.ensureReady(options),
  checkSqliteWal: async () => {
    const db = await sqliteDb.ensureReady();
    const [row] = await db.raw('PRAGMA journal_mode');
    return row?.journal_mode === 'wal';
  },
  setDatabase: (customKnex) => sqliteDb.setDb(customKnex),
};
