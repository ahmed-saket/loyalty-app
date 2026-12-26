import { ValidationError, ConflictError } from "../errors/domain-error.js";
import { MAX_MONEY_CENTS, parseStrictMoneyCents, formatCents } from "../value-objects/money.js";
import { validateOperationId, MAX_DATABASE_INTEGER } from "../value-objects/points.js";
import { calculateEarnedPoints, normalizePointsMultiplier } from "../policies/loyalty-policy.js";

/**
 * Pure sales invoice domain entity rules.
 */
export const ALLOWED_PAYMENT_METHODS = Object.freeze(["CASH", "CARD", "TRANSFER", "OTHER"]);
const PAYMENT_METHOD_SET = new Set(ALLOWED_PAYMENT_METHODS);

export function validateSaleInvoiceInput({
  amountLyd,
  discountLyd = "0",
  voucherCode = "",
  multiplier = 1,
  paymentMethod = "CASH",
  note = "",
  operationId,
}) {
  try {
    const subtotalCents = parseStrictMoneyCents(amountLyd);
    const discountCents = parseStrictMoneyCents(discountLyd);
    const cleanOperationId = validateOperationId(operationId);
    const cleanVoucherCode = String(voucherCode || "").trim().toUpperCase() || null;
    const method = String(paymentMethod || "CASH").trim().toUpperCase();
    const pointsMultiplier = normalizePointsMultiplier(multiplier);
    const cleanNote = String(note || "").trim();

    if (subtotalCents <= 0n || subtotalCents > MAX_MONEY_CENTS || discountCents < 0n || discountCents > subtotalCents) {
      throw new ValidationError("قيمة الفاتورة أو الخصم أو طريقة الدفع غير صالحة.");
    }
    if (!PAYMENT_METHOD_SET.has(method)) {
      throw new ValidationError("قيمة الفاتورة أو الخصم أو طريقة الدفع غير صالحة.");
    }
    return {
      subtotalCents,
      discountCents,
      afterDiscountCents: subtotalCents - discountCents,
      cleanOperationId,
      cleanVoucherCode,
      method,
      pointsMultiplier,
      cleanNote,
    };
  } catch (error) {
    if (error.status) throw error;
    throw new ValidationError("قيمة الفاتورة أو الخصم أو طريقة الدفع غير صالحة.");
  }
}

export function matchesExistingInvoice(prior, input, customerId) {
  return Number(prior.customer_id) === Number(customerId)
    && parseStrictMoneyCents(prior.subtotal_lyd) === input.subtotalCents
    && parseStrictMoneyCents(prior.discount_lyd) === input.discountCents
    && String(prior.voucher_code || "") === String(input.cleanVoucherCode || "")
    && Number(prior.points_multiplier || 1) === input.pointsMultiplier
    && String(prior.payment_method) === input.method;
}

export function calculateInvoicePoints(eligibleCents, pointsMultiplier, currentCustomerPoints) {
  const earnedPoints = calculateEarnedPoints(formatCents(eligibleCents), null, pointsMultiplier);
  if (!Number.isSafeInteger(earnedPoints) || earnedPoints < 0) {
    throw new ConflictError("النقاط المحسوبة خارج النطاق المسموح.");
  }
  const nextPoints = Number(currentCustomerPoints || 0) + earnedPoints;
  if (!Number.isSafeInteger(nextPoints) || nextPoints > MAX_DATABASE_INTEGER) {
    throw new ConflictError("رصيد النقاط خارج النطاق المسموح.");
  }
  return { earnedPoints, nextPoints };
}

export function buildInvoiceNumber(operationId, now = new Date()) {
  return "ND-" + now.toISOString().slice(0, 10).replace(/-/g, "") + "-" +
    String(operationId).replace(/-/g, "").toUpperCase();
}
