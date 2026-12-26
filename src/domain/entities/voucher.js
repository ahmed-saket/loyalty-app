import { ValidationError } from "../errors/domain-error.js";
import { VOUCHER_STATUSES, ALLOWED_VOUCHER_STATUSES } from "../policies/voucher-policy.js";

/**
 * Pure shopping voucher entity helpers.
 */
export { VOUCHER_STATUSES, ALLOWED_VOUCHER_STATUSES };

export function validateVoucherCorrectionReason(reason) {
  const clean = String(reason || "").trim();
  if (clean.length < 8 || clean.length > 500) {
    throw new ValidationError("يرجى إدخال سبب واضح للتصحيح (8 إلى 500 حرف).");
  }
  return clean;
}

export function isUuid(value) {
  return /^[0-9a-f-]{36}$/i.test(String(value || ""));
}
