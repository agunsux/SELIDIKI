const logger = require('../utils/logger');
const { validateCorsOrigins } = require('../utils/corsOrigins');

function verifyProdEnv(env = process.env, { warn = true } = {}) {
  const missing = [];
  if ((env.ENTITY_HMAC_SECRET?.trim().length || 0) < 32) missing.push('ENTITY_HMAC_SECRET (minimum 32 characters)');
  if (!env.JWT_SECRET?.trim()) missing.push('JWT_SECRET');
  if (!validateCorsOrigins(env.CORS_ORIGIN)) {
    missing.push('CORS_ORIGIN (comma-separated explicit http/https origins, no wildcards)');
  }
  if (!env.PILOT_API_KEYS?.split(',').some(key => key.trim()) && !env.SUPABASE_JWT_SECRET?.trim()) {
    missing.push('PILOT_API_KEYS or SUPABASE_JWT_SECRET');
  }
  if (missing.length) throw new Error(`Invalid production environment: ${missing.join(', ')}`);
  if (warn && !env.BANK_VALIDATION_API_KEY?.trim()) {
    logger.warn('BANK_VALIDATION_API_KEY is unset; bank validation is in fallback mode (nameValidated: false)');
  }
}

if (require.main === module) {
  try {
    verifyProdEnv(process.env, { warn: !process.argv.includes('--check-only') });
  } catch (err) {
    logger.error(err.message);
    process.exitCode = 1;
  }
}

module.exports = verifyProdEnv;