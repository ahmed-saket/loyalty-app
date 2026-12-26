import { ConflictError, ValidationError } from "../errors/domain-error.js";
import { moneyToCents } from "../value-objects/money.js";
import { MAX_DATABASE_INTEGER } from "../value-objects/points.js";
import { determineTier } from "../policies/tier-policy.js";

/**
 * Pure transaction domain entity rules: idempotency matching,
 * reversal eligibility, and balance transition calculations.
 */
export const TRANSACTION_TYPES = Object.freeze({
  EARN: "EARN",
  REDEEM: "REDEEM",
  BONUS: "BONUS",
  REFUND: "REFUND",
});

export const VALID_TRANSACTION_TYPES = new Set(Object.values(TRANSACTION_TYPES));

export function matchesOperation(existing, { customerId, txType, amountCents, pointsDelta, note }) {
  if (!existing) return false;
  try {
    return Number(existing.customer_id) === Number(customerId)
      && existing.tx_type === txType
      && moneyToCents(existing.amount_lyd) === amountCents
      && Number(existing.points_delta) === Number(pointsDelta)
      && String(existing.note || "") === String(note || "");
  } catch {
    return false;
  }
}

export function assertReversibleTransaction(origTx, customerId) {
  if (!origTx
      || Number(origTx.customer_id) !== Number(customerId)
      || (origTx.tx_type !== TRANSACTION_TYPES.EARN && origTx.tx_type !== TRANSACTION_TYPES.REDEEM)) {
    throw new ValidationError("لا يمكن عكس هذه العملية أو أنها لا تخص هذا العميل.");
  }
}

export function calculateEarnTransition(customer, amountCents, earnedPoints, maxMoneyCents) {
  const currentPoints = Number(customer.points || 0);
  const nextPoints = currentPoints + earnedPoints;
  if (!Number.isSafeInteger(nextPoints) || nextPoints < 0 || nextPoints > MAX_DATABASE_INTEGER) {
    throw new ConflictError("رصيد النقاط خارج النطاق المسموح.");
  }

  let nextSpentCents;
  try {
    nextSpentCents = moneyToCents(customer.total_spent_lyd || 0) + amountCents;
  } catch {
    throw new ConflictError("تعذر التحقق من إجمالي إنفاق العميل. يلزم إجراء مطابقة للبيانات.");
  }
  if (nextSpentCents < 0n || nextSpentCents > maxMoneyCents) {
    throw new ConflictError("إجمالي الإنفاق خارج النطاق المسموح.");
  }
  return { nextPoints, nextSpentCents, nextTier: determineTier(nextPoints) };
}

export function calculateRedeemTransition(customer, pointsToRedeem) {
  const currentPoints = Number(customer.points || 0);
  if (currentPoints < pointsToRedeem) {
    throw new ValidationError("رصيد النقاط غير كافٍ لإصدار هذه القسائم.");
  }
  const nextPoints = currentPoints - pointsToRedeem;
  return { nextPoints, nextTier: determineTier(nextPoints) };
}

export function calculateReversalTransition(customer, origTx) {
  const reversalDelta = -Number(origTx.points_delta || 0);
  const currentPoints = Number(customer.points || 0);
  const nextPoints = currentPoints + reversalDelta;
  if (!Number.isSafeInteger(nextPoints) || nextPoints < 0) {
    throw new ConflictError("لا يمكن عكس العملية لأن بعض النقاط قد استُخدمت بالفعل. لم يتم إجراء أي تغيير.");
  }

  let nextSpentCents;
  try {
    const currentSpentCents = moneyToCents(customer.total_spent_lyd || 0);
    const spentDeltaCents = origTx.tx_type === TRANSACTION_TYPES.EARN ? -moneyToCents(origTx.amount_lyd) : 0n;
    nextSpentCents = currentSpentCents + spentDeltaCents;
  } catch {
    throw new ConflictError("تعذر التحقق من إنفاق العميل. لم يتم إجراء أي تغيير.");
  }
  if (nextSpentCents < 0n) {
    throw new ConflictError("لا يمكن عكس قيمة الشراء لأن إجمالي الإنفاق المسجل غير كافٍ.");
  }
  return {
    reversalDelta,
    nextPoints,
    nextSpentCents,
    nextTier: determineTier(nextPoints),
  };
}
