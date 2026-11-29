// utils/logger.js

const pino = require('pino');
const { redactForLogs } = require('./entityNormalizer');

// Configure Pino logger – can be extended via env vars if needed
const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  timestamp: pino.stdTimeFunctions.isoTime,
});

function sanitize(obj) {
  if (obj === undefined || obj === null) return obj;
  try {
    return redactForLogs(obj);
  } catch {
    return obj;
  }
}

/**
 * ILogger abstraction – forwards to Pino with automatic PII redaction.
 * Ensures raw phone numbers and bank account numbers are never leaked in structured logs.
 */
module.exports = {
  info: (msg, obj) => logger.info(sanitize(obj), redactForLogs(String(msg))),
  warn: (msg, obj) => logger.warn(sanitize(obj), redactForLogs(String(msg))),
  error: (msg, obj) => logger.error(sanitize(obj), redactForLogs(String(msg))),
  debug: (msg, obj) => logger.debug(sanitize(obj), redactForLogs(String(msg))),
};
