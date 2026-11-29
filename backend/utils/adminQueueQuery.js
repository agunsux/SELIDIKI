const { ValidationError } = require('./errors');

module.exports = function parseQueueQuery({ status = undefined, limit = 50 }, allowedStatuses) {
  const normalizedStatus = status === undefined ? allowedStatuses[0]
    : typeof status === 'string' ? status.trim().toUpperCase() : null;
  if (!allowedStatuses.includes(normalizedStatus)) {
    throw new ValidationError('Status antrean tidak valid', 'INVALID_STATUS');
  }
  if (!['string', 'number'].includes(typeof limit) || !/^\d{1,3}$/.test(String(limit)) || Number(limit) < 1 || Number(limit) > 100) {
    throw new ValidationError('Limit harus berupa bilangan bulat 1 sampai 100', 'INVALID_LIMIT');
  }
  return { status: normalizedStatus, limit: Number(limit) };
};