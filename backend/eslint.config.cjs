module.exports = [
  { ignores: ['coverage/**', 'data/**/db.sqlite*'] },
  {
    files: ['services/verifiedEntityService.js', 'services/liveUrlVerifierService.js', 'services/urlShieldService.js', 'services/mobileBootstrapService.js', 'services/socialEngineeringService.js', 'services/verifiedSellerService.js', 'services/preTransferCheckService.js'],
    rules: {
      'no-restricted-modules': ['error', { paths: ['knex', 'sqlite3', 'pg', 'firebase-admin', '../utils/db'], patterns: ['../db/**', '../providers/**', '../routes/**', '../repositories/**'] }],
    },
  },
  {
    files: ['**/*.js', '**/*.cjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'commonjs' },
    rules: {
      'no-debugger': 'error',
      'no-dupe-args': 'error',
      'no-dupe-keys': 'error',
      'no-duplicate-case': 'error',
      'no-unreachable': 'error',
      'valid-typeof': 'error',
    },
  },
  {
    files: ['routes/blogRoutes.js', 'services/blogService.js', 'repositories/BlogRepository.js'],
    rules: {
      'no-restricted-modules': ['error', { paths: ['knex', 'sqlite3', 'pg', 'firebase-admin'], patterns: ['../db/**', '../utils/db', '../providers/**'] }],
    },
  },
  {
    files: ['routes/blogRoutes.js'],
    rules: {
      'no-restricted-modules': ['error', { paths: ['knex', 'sqlite3', 'pg', 'firebase-admin', '../repositories', '../utils/db'], patterns: ['../db/**', '../providers/**', '../repositories/**'] }],
    },
  },
  {
    files: ['services/blogService.js'],
    rules: {
      'no-restricted-modules': ['error', { paths: ['knex', 'sqlite3', 'pg', 'firebase-admin', '../utils/db'], patterns: ['../db/**', '../providers/**', '../repositories/**', '../routes/**'] }],
    },
  },
  {
    files: ['routes/authRoutes.js', 'services/authService.js', 'repositories/AuthRepository.js'],
    rules: {
      'no-restricted-modules': ['error', { paths: ['knex', 'sqlite3', 'pg', 'firebase-admin'], patterns: ['../db/**', '../utils/db', '../providers/**'] }],
    },
  },
  {
    files: ['routes/authRoutes.js'],
    rules: {
      'no-restricted-modules': ['error', { paths: ['knex', 'sqlite3', 'pg', 'firebase-admin', '../repositories', '../utils/db'], patterns: ['../db/**', '../providers/**', '../repositories/**'] }],
    },
  },
  {
    files: ['services/authService.js'],
    rules: {
      'no-restricted-modules': ['error', { paths: ['knex', 'sqlite3', 'pg', 'firebase-admin', '../utils/db'], patterns: ['../db/**', '../providers/**', '../repositories/**', '../routes/**'] }],
    },
  },
];