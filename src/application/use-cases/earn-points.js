import { assertUnitOfWork } from "../ports/unit-of-work.js";
import { ValidationError, NotFoundError, operationConflictError } from "../../domain/errors/domain-error.js";
import {
  MAX_MONEY_CENTS,
  moneyToCents,
  formatCents,
} from "../../domain/value-objects/money.js";
import { validateOperationId } from "../../domain/value-objects/points.js";
import { calculateEarnedPoints } from "../../domain/policies/loyalty-policy.js";
import {
  TRANSACTION_TYPES,
  matchesOperation,
  calculateEarnTransition,
} from "../../domain/entities/transaction.js";

/**
 * Use case: credit loyalty points and eligible spend for a purchase.
 * Pure application orchestration with zero SQL or runtime dependencies.
 */
export function makeEarnPointsUseCase({ unitOfWork }) {
  assertUnitOfWork(unitOfWork);

  return async function earnPoints({
    customerId,
    amountLyd,
    pointsPerLyd,
    multiplier,
    note,
    operationId,
  }) {
    let amountCents, earnedPoints, cleanNote, cleanOperationId;
    try {
      amountCents = moneyToCents(amountLyd);
      if (amountCents <= 0n || amountCents > MAX_MONEY_CENTS) {
        throw new Error("invalid amount");
      }
      earnedPoints = calculateEarnedPoints(amountLyd, pointsPerLyd, multiplier);
      cleanNote = String(note || "").trim() || "شراء";
      cleanOperationId = validateOperationId(operationId);
    } catch (err) {
      if (err.status) throw err;
      throw new ValidationError("يرجى إدخال قيمة فاتورة وإعداد نقاط صحيحين وبحد أقصى منزلتين عشريتين.");
    }

    return unitOfWork.run(async ({ customers, transactions }) => {
      const customer = await customers.findByIdForUpdate(customerId);
      if (!customer) throw new NotFoundError("العميل غير موجود.");

      const existing = await transactions.findByOperationId(cleanOperationId);
      if (existing) {
        if (!matchesOperation(existing, {
          customerId,
          txType: TRANSACTION_TYPES.EARN,
          amountCents,
          pointsDelta: earnedPoints,
          note: cleanNote,
        })) throw operationConflictError();
        return {
          customer,
          earnedPoints: Number(existing.points_delta),
          transaction: existing,
          duplicate: true,
        };
      }

      const { nextPoints, nextSpentCents, nextTier } = calculateEarnTransition(
        customer,
        amountCents,
        earnedPoints,
        MAX_MONEY_CENTS
      );
      const updatedCustomer = await customers.updateBalanceAndTier({
        customerId,
        points: nextPoints,
        totalSpentLyd: formatCents(nextSpentCents),
        tier: nextTier,
      });
      const inserted = await transactions.insertEarn({
        customerId,
        amountLyd: formatCents(amountCents),
        pointsDelta: earnedPoints,
        note: cleanNote,
        operationId: cleanOperationId,
      });
      if (!inserted) throw operationConflictError();

      return {
        customer: updatedCustomer,
        earnedPoints,
        transaction: inserted,
        duplicate: false,
      };
    });
  };
}
