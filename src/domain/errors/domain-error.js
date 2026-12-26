/**
 * Pure domain error hierarchy preserving HTTP-compatible status codes
 * without importing any HTTP or framework module.
 */
export class DomainError extends Error {
  constructor(message, { status = 400, code = "DOMAIN_ERROR", meta = null } = {}) {
    super(message);
    this.name = this.constructor.name;
    this.status = status;
    this.code = code;
    if (meta !== null) this.meta = meta;
  }
}

export class ValidationError extends DomainError {
  constructor(message, meta = null) {
    super(message, { status: 400, code: "VALIDATION_ERROR", meta });
  }
}

export class UnauthorizedError extends DomainError {
  constructor(message, meta = null) {
    super(message, { status: 401, code: "UNAUTHORIZED", meta });
  }
}

export class ForbiddenError extends DomainError {
  constructor(message, meta = null) {
    super(message, { status: 403, code: "FORBIDDEN", meta });
  }
}

export class NotFoundError extends DomainError {
  constructor(message, meta = null) {
    super(message, { status: 404, code: "NOT_FOUND", meta });
  }
}

export class ConflictError extends DomainError {
  constructor(message, meta = null) {
    super(message, { status: 409, code: "CONFLICT", meta });
  }
}

export function operationConflictError(message = "معرّف العملية مستخدم بالفعل لعملية مختلفة. يرجى بدء عملية جديدة.") {
  return new ConflictError(message);
}
