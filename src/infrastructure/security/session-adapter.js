import {
  buildClearSessionCookie,
  buildSessionCookie,
  clearFailedAttempts,
  createStaffSession,
  destroyAllStaffSessions,
  destroyStaffSession,
  getSecurityConfig,
  recordFailedAttempt,
  reserveAttempt,
  validateStaffRequest,
  verifyAdminSecret,
} from "../../auth.js";
import {
  clearCustomerSessionCookie,
  createCustomerSession,
  destroyCustomerSession,
  newCustomerSecret,
  releaseCustomerPinRequest,
  reserveCustomerPinRequest,
  validateCustomerSession,
} from "../../customer-security.js";

/**
 * Infrastructure session and rate-limit adapter delegating to the
 * established PostgreSQL-backed staff, admin, and customer session stores.
 */
export function createSessionAdapter(sql, env) {
  return {
    staff: {
      getConfig: () => getSecurityConfig(sql, env),
      validate: (request) => validateStaffRequest(request, sql, env),
      create: (ttlSeconds) => createStaffSession(sql, ttlSeconds),
      destroy: (request) => destroyStaffSession(sql, request),
      destroyAll: () => destroyAllStaffSessions(sql),
      buildCookie: buildSessionCookie,
      buildClearCookie: buildClearSessionCookie,
      reserveAttempt: (ipKey) => reserveAttempt(sql, ipKey),
      recordFailure: (ipKey, attempt) => recordFailedAttempt(sql, ipKey, attempt),
      clearFailures: (ipKey) => clearFailedAttempts(sql, ipKey),
    },
    admin: {
      verifySecret: (request, body) => verifyAdminSecret(request, body, env),
      reserveAttempt: (ipKey) => reserveAttempt(sql, ipKey),
      recordFailure: (ipKey, attempt) => recordFailedAttempt(sql, ipKey, attempt),
      clearFailures: (ipKey) => clearFailedAttempts(sql, ipKey),
    },
    customer: {
      create: (customerId, isHttps) => createCustomerSession(sql, customerId, isHttps),
      validate: (request) => validateCustomerSession(sql, request),
      destroy: (request) => destroyCustomerSession(sql, request),
      clearCookie: clearCustomerSessionCookie,
      newEnrollmentSecret: newCustomerSecret,
      reservePinAttempt: (ip, normalizedPhone) => reserveCustomerPinRequest(sql, ip, normalizedPhone),
      releasePinAttempt: (reservation) => releaseCustomerPinRequest(sql, reservation),
    },
  };
}
