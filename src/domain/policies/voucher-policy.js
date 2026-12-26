import { ValidationError, ConflictError } from "../errors/domain-error.js";
import { MONEY_SCALE, MAX_MONEY_CENTS, moneyToCents } from "../value-objects/money.js";

/**
 * Pure shopping voucher business policy.
 */
export const POINTS_PER_SHOPPING_VOUCHER = 200;
export const SHOPPING_VOUCHER_VALUE_LYD = 100;
export const VOUCHER_STATUSES = Object.freeze({
  AVAILABLE: "AVAILABLE",
  PARTIALLY_USED: "PARTIALLY_USED",
  REDEEMED: "REDEEMED",
  CANCELLED: "CANCELLED",
});
export const ALLOWED_VOUCHER_STATUSES = new Set(Object.values(VOUCHER_STATUSES));

export function calculateVoucherRedemption(pointsToRedeem) {
  const pts = Number(pointsToRedeem);
  if (!Number.isSafeInteger(pts) || pts <= 0) {
    throw new ValidationError("يرجى إدخال عدد نقاط صحيح للاستبدال.");
  }
  if (pts % POINTS_PER_SHOPPING_VOUCHER !== 0) {
    throw new ValidationError(
      "يمكن استبدال النقاط بمضاعفات 200 فقط. كل 200 نقطة تمنح قسيمة مشتريات بقيمة 100 د.ل."
    );
  }
  const voucherCount = pts / POINTS_PER_SHOPPING_VOUCHER;
  const discountCents = BigInt(voucherCount) * BigInt(SHOPPING_VOUCHER_VALUE_LYD) * MONEY_SCALE;
  if (discountCents <= 0n || discountCents > MAX_MONEY_CENTS) {
    throw new ValidationError("إعداد قيمة القسيمة أو معرّف العملية غير صالح.");
  }
  return { points: pts, voucherCount, discountCents, voucherValueLyd: SHOPPING_VOUCHER_VALUE_LYD };
}

export function canApplyVoucher(voucher, amountDueCents) {
  if (!voucher) return false;
  if (![VOUCHER_STATUSES.AVAILABLE, VOUCHER_STATUSES.PARTIALLY_USED].includes(voucher.status)) {
    return false;
  }
  return moneyToCents(voucher.remaining_value_lyd) > 0n && amountDueCents >= 0n;
}

export function calculateVoucherApplication(voucher, afterDiscountCents) {
  if (!canApplyVoucher(voucher, afterDiscountCents)) {
    throw new ConflictError("هذه القسيمة غير متاحة للاستخدام.");
  }
  const remaining = moneyToCents(voucher.remaining_value_lyd);
  const applied = remaining < afterDiscountCents ? remaining : afterDiscountCents;
  const nextRemaining = remaining - applied;
  const nextStatus = nextRemaining === 0n ? VOUCHER_STATUSES.REDEEMED : VOUCHER_STATUSES.PARTIALLY_USED;
  return { previousCents: remaining, appliedCents: applied, remainingCents: nextRemaining, nextStatus };
}

export function assertVoucherCanBeCancelledOnReversal(voucher) {
  const face = moneyToCents(voucher.face_value_lyd);
  const remaining = moneyToCents(voucher.remaining_value_lyd);
  if (remaining !== face || voucher.status === VOUCHER_STATUSES.CANCELLED) {
    throw new ConflictError(
      "لا يمكن عكس إصدار القسيمة بعد استخدامها. أعد قيمة القسيمة عبر مرتجع الفاتورة أولاً."
    );
  }
  return face;
}

export function calculateVoucherRestoration(application) {
  const amount = moneyToCents(application.amount_lyd) - moneyToCents(application.refunded_lyd || 0);
  if (amount <= 0n) return null;
  const previous = moneyToCents(application.remaining_value_lyd);
  const face = moneyToCents(application.face_value_lyd);
  const next = previous + amount;
  if (next > face) {
    throw new ConflictError("تعذر إعادة رصيد القسيمة بسبب اختلاف في سجل الرصيد. لم يتم تنفيذ المرتجع.");
  }
  const nextStatus = next === face ? VOUCHER_STATUSES.AVAILABLE : VOUCHER_STATUSES.PARTIALLY_USED;
  return { amountCents: amount, previousCents: previous, nextCents: next, nextStatus };
}
