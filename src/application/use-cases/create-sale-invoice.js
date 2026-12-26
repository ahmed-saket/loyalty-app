import { assertUnitOfWork } from "../ports/unit-of-work.js";
import { ConflictError, NotFoundError } from "../../domain/errors/domain-error.js";
import { MAX_MONEY_CENTS, parseStrictMoneyCents, formatCents } from "../../domain/value-objects/money.js";
import { determineTier } from "../../domain/policies/tier-policy.js";
import { calculateVoucherApplication } from "../../domain/policies/voucher-policy.js";
import {
  validateSaleInvoiceInput,
  matchesExistingInvoice,
  calculateInvoicePoints,
  buildInvoiceNumber,
} from "../../domain/entities/invoice.js";

/**
 * Use case: create a sales invoice, apply optional shopping voucher,
 * credit loyalty points, and record cash payment atomically.
 */
export function makeCreateSaleInvoiceUseCase({ unitOfWork, idGenerator, clock = () => new Date() }) {
  assertUnitOfWork(unitOfWork);
  if (!idGenerator || typeof idGenerator.uuid !== "function") {
    throw new Error("An idGenerator implementing uuid() is required.");
  }

  return async function createSaleInvoice({
    customerId,
    amountLyd,
    discountLyd = "0",
    voucherCode = "",
    multiplier = 1,
    paymentMethod = "CASH",
    note = "",
    operationId,
  }) {
    const input = validateSaleInvoiceInput({
      amountLyd,
      discountLyd,
      voucherCode,
      multiplier,
      paymentMethod,
      note,
      operationId,
    });

    return unitOfWork.run(async ({ customers, transactions, invoices, vouchers }) => {
      const customer = await customers.findByIdForUpdate(customerId);
      if (!customer) throw new NotFoundError("العميل غير موجود.");

      const prior = await invoices.findByOperationIdForUpdate(input.cleanOperationId);
      if (prior) {
        if (!matchesExistingInvoice(prior, input, customerId)) {
          throw new ConflictError("معرّف العملية مستخدم بالفعل لفاتورة مختلفة.");
        }
        const tx = await transactions.findByOperationId(input.cleanOperationId);
        const customerVouchers = await vouchers.listByCustomer(customerId);
        return {
          invoice: prior,
          transaction: tx,
          customer,
          earnedPoints: Number(tx?.points_delta || 0),
          voucherAppliedLyd: Number(prior.voucher_discount_lyd || 0),
          vouchers: customerVouchers,
          duplicate: true,
        };
      }

      let voucher = null;
      let voucherPlan = null;
      let voucherAppliedCents = 0n;
      if (input.cleanVoucherCode) {
        voucher = await vouchers.findByCodeAndCustomerForUpdate(input.cleanVoucherCode, customerId);
        if (!voucher) {
          throw new NotFoundError("قسيمة المشتريات غير موجودة أو لا تخص هذا العميل.");
        }
        voucherPlan = calculateVoucherApplication(voucher, input.afterDiscountCents);
        voucherAppliedCents = voucherPlan.appliedCents;
      }

      const eligibleCents = input.afterDiscountCents - voucherAppliedCents;
      const { earnedPoints, nextPoints } = calculateInvoicePoints(
        eligibleCents,
        input.pointsMultiplier,
        customer.points
      );

      const invoiceNumber = buildInvoiceNumber(input.cleanOperationId, clock());
      const invoice = await invoices.insertInvoice({
        invoiceNumber,
        operationId: input.cleanOperationId,
        customerId,
        subtotalLyd: formatCents(input.subtotalCents),
        discountLyd: formatCents(input.discountCents),
        voucherDiscountLyd: formatCents(voucherAppliedCents),
        voucherCode: input.cleanVoucherCode,
        pointsMultiplier: input.pointsMultiplier,
        eligiblePurchaseLyd: formatCents(eligibleCents),
        paymentMethod: input.method,
        note: input.cleanNote,
      });

      const currentSpent = parseStrictMoneyCents(customer.total_spent_lyd || 0);
      const nextSpent = currentSpent + eligibleCents;
      if (nextSpent < 0n || nextSpent > MAX_MONEY_CENTS) {
        throw new ConflictError("إجمالي الإنفاق خارج النطاق المسموح.");
      }
      const updatedCustomer = await customers.updateBalanceAndTier({
        customerId,
        points: nextPoints,
        totalSpentLyd: formatCents(nextSpent),
        tier: determineTier(nextPoints),
      });

      const insertedTx = await transactions.insertEarn({
        customerId,
        amountLyd: formatCents(eligibleCents),
        pointsDelta: earnedPoints,
        note: input.cleanNote || "شراء / فاتورة " + invoiceNumber,
        operationId: input.cleanOperationId,
        invoiceId: invoice.id,
      });

      if (eligibleCents > 0n) {
        await invoices.insertPayment({
          invoiceId: invoice.id,
          amountLyd: formatCents(eligibleCents),
          paymentMethod: input.method,
          recordedBy: "CASHIER",
        });
      }

      if (voucher && voucherPlan && voucherAppliedCents > 0n) {
        await vouchers.updateBalanceAndStatus({
          voucherId: voucher.id,
          remainingValueLyd: formatCents(voucherPlan.remainingCents),
          status: voucherPlan.nextStatus,
        });
        await vouchers.insertApplication({
          voucherId: voucher.id,
          invoiceId: invoice.id,
          amountLyd: formatCents(voucherAppliedCents),
          operationId: input.cleanOperationId,
          createdBy: "CASHIER",
        });
        await vouchers.insertEvent({
          eventId: idGenerator.uuid(),
          voucherId: voucher.id,
          customerId,
          eventType: "APPLIED",
          amountLyd: formatCents(voucherAppliedCents),
          previousBalanceLyd: formatCents(voucherPlan.previousCents),
          newBalanceLyd: formatCents(voucherPlan.remainingCents),
          invoiceId: invoice.id,
          operationId: input.cleanOperationId + ":APPLIED",
          actorRole: "CASHIER",
        });
      }

      const customerVouchers = await vouchers.listByCustomer(customerId);
      return {
        invoice,
        transaction: insertedTx,
        customer: updatedCustomer,
        earnedPoints,
        voucherAppliedLyd: Number(voucherAppliedCents) / 100,
        voucherRemainingLyd: voucherPlan ? Number(voucherPlan.remainingCents) / 100 : 0,
        vouchers: customerVouchers,
        duplicate: false,
      };
    });
  };
}
