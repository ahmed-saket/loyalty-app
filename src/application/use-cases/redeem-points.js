import { assertUnitOfWork } from "../ports/unit-of-work.js";
import { ValidationError, NotFoundError, operationConflictError } from "../../domain/errors/domain-error.js";
import { moneyToCents, formatCents, centsToNumber } from "../../domain/value-objects/money.js";
import { validateOperationId } from "../../domain/value-objects/points.js";
import {
  SHOPPING_VOUCHER_VALUE_LYD,
  POINTS_PER_SHOPPING_VOUCHER,
  VOUCHER_STATUSES,
  calculateVoucherRedemption,
} from "../../domain/policies/voucher-policy.js";
import {
  TRANSACTION_TYPES,
  matchesOperation,
  calculateRedeemTransition,
} from "../../domain/entities/transaction.js";

/**
 * Use case: redeem loyalty points into one or more shopping vouchers atomically.
 */
export function makeRedeemPointsUseCase({ unitOfWork, idGenerator, voucherCodeGenerator }) {
  assertUnitOfWork(unitOfWork);
  if (!idGenerator || typeof idGenerator.uuid !== "function") {
    throw new Error("An idGenerator implementing uuid() is required.");
  }
  if (typeof voucherCodeGenerator !== "function") {
    throw new Error("A voucherCodeGenerator function is required.");
  }

  return async function redeemPoints({
    customerId,
    pointsToRedeem,
    note,
    operationId,
  }) {
    const { points: pts, voucherCount, discountCents, voucherValueLyd } = calculateVoucherRedemption(pointsToRedeem);
    let cleanNote, cleanOperationId;
    try {
      const providedNote = String(note || "").trim();
      cleanNote = providedNote
        ? "إصدار قسائم مشتريات: " + providedNote
        : "إصدار قسائم مشتريات (" + voucherCount + " × " + SHOPPING_VOUCHER_VALUE_LYD + " د.ل)";
      cleanOperationId = validateOperationId(operationId);
    } catch (err) {
      if (err.status) throw err;
      throw new ValidationError("إعداد قيمة القسيمة أو معرّف العملية غير صالح.");
    }

    return unitOfWork.run(async ({ customers, transactions, vouchers }) => {
      const customer = await customers.findByIdForUpdate(customerId);
      if (!customer) throw new NotFoundError("العميل غير موجود.");

      const existing = await transactions.findByOperationId(cleanOperationId);
      if (existing) {
        if (!matchesOperation(existing, {
          customerId,
          txType: TRANSACTION_TYPES.REDEEM,
          amountCents: discountCents,
          pointsDelta: -pts,
          note: cleanNote,
        })) throw operationConflictError();
        const priorVouchers = await vouchers.findByIssueOperation(cleanOperationId);
        return {
          customer,
          redeemedPoints: -Number(existing.points_delta),
          voucherCount,
          voucherValueLyd,
          discountLyd: centsToNumber(moneyToCents(existing.amount_lyd)),
          transaction: existing,
          vouchers: priorVouchers,
          duplicate: true,
        };
      }

      const { nextPoints, nextTier } = calculateRedeemTransition(customer, pts);
      const updatedCustomer = await customers.updateBalanceAndTier({
        customerId,
        points: nextPoints,
        totalSpentLyd: null,
        tier: nextTier,
      });

      const insertedTx = await transactions.insertRedeem({
        customerId,
        amountLyd: formatCents(discountCents),
        pointsDelta: -pts,
        note: cleanNote,
        operationId: cleanOperationId,
      });
      if (!insertedTx) throw operationConflictError();

      const issued = [];
      for (let ordinal = 1; ordinal <= voucherCount; ordinal++) {
        const voucherId = idGenerator.uuid();
        const code = voucherCodeGenerator();
        const voucher = await vouchers.insertIssuedVoucher({
          id: voucherId,
          voucherCode: code,
          customerId,
          sourceTransactionId: insertedTx.id,
          issueOperationId: cleanOperationId,
          issueOrdinal: ordinal,
          pointsConverted: POINTS_PER_SHOPPING_VOUCHER,
          faceValueLyd: SHOPPING_VOUCHER_VALUE_LYD,
          remainingValueLyd: SHOPPING_VOUCHER_VALUE_LYD,
          status: VOUCHER_STATUSES.AVAILABLE,
          issuedBy: "CASHIER",
        });
        await vouchers.insertEvent({
          eventId: idGenerator.uuid(),
          voucherId,
          customerId,
          eventType: "ISSUED",
          amountLyd: formatCents(BigInt(SHOPPING_VOUCHER_VALUE_LYD) * 100n),
          previousBalanceLyd: "0.00",
          newBalanceLyd: formatCents(BigInt(SHOPPING_VOUCHER_VALUE_LYD) * 100n),
          invoiceId: null,
          operationId: cleanOperationId + ":" + ordinal + ":ISSUED",
          actorRole: "CASHIER",
        });
        issued.push(voucher);
      }

      return {
        customer: updatedCustomer,
        redeemedPoints: pts,
        voucherCount,
        voucherValueLyd,
        discountLyd: centsToNumber(discountCents),
        transaction: insertedTx,
        vouchers: issued,
        duplicate: false,
      };
    });
  };
}
