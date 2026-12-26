import { ValidationError } from "../errors/domain-error.js";

/**
 * Pure points and operation-id value-object helpers.
 */
export const MAX_DATABASE_INTEGER = 2147483647;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function safePointsInteger(value, message = "Calculated points exceed the supported range.") {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new Error(message);
  return n;
}

export function assertValidPointsBalance(points, message = "رصيد النقاط خارج النطاق المسموح.") {
  if (!Number.isSafeInteger(points) || points < 0 || points > MAX_DATABASE_INTEGER) {
    throw new Error(message);
  }
  return points;
}

export function validateOperationId(value) {
  const id = String(value || "").trim().toLowerCase();
  if (!UUID_PATTERN.test(id)) {
    throw new ValidationError("معرّف العملية غير صالح. يرجى إعادة المحاولة.");
  }
  return id;
}

export function parsePositiveTransactionId(value) {
  if (value === undefined || value === null || String(value).trim() === "") return null;
  const raw = String(value).trim();
  const parsed = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new ValidationError("رقم العملية غير صالح.");
  }
  return parsed;
}
