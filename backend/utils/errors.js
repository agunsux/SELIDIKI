// utils/errors.js
/**
 * Domain & HTTP error classes for clean business status codes
 * (400, 401, 403, 404, 409, 422, 429) — never raw 500 for validation/domain errors.
 */

class DomainError extends Error {
  constructor(message, statusCode = 400, code = 'DOMAIN_ERROR', details = null) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.status = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

class ValidationError extends DomainError {
  constructor(message, code = 'VALIDATION_ERROR', details = null) {
    super(message, 400, code, details);
  }
}

class UnauthorizedError extends DomainError {
  constructor(message = 'Autentikasi diperlukan', code = 'UNAUTHORIZED', details = null) {
    super(message, 401, code, details);
  }
}

class ForbiddenError extends DomainError {
  constructor(message = 'Hak akses tidak cukup', code = 'FORBIDDEN', details = null) {
    super(message, 403, code, details);
  }
}

class NotFoundError extends DomainError {
  constructor(message = 'Resource tidak ditemukan', code = 'NOT_FOUND', details = null) {
    super(message, 404, code, details);
  }
}

class ConflictError extends DomainError {
  constructor(message = 'Konflik data terdeteksi', code = 'CONFLICT', details = null) {
    super(message, 409, code, details);
  }
}

class UnprocessableEntityError extends DomainError {
  constructor(message = 'Data tidak dapat diproses', code = 'UNPROCESSABLE_ENTITY', details = null) {
    super(message, 422, code, details);
  }
}

class RateLimitError extends DomainError {
  constructor(message = 'Terlalu banyak permintaan. Coba lagi nanti.', code = 'RATE_LIMITED', details = null) {
    super(message, 429, code, details);
  }
}

module.exports = {
  DomainError,
  ValidationError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  UnprocessableEntityError,
  RateLimitError,
};
