import { assertUnitOfWork } from "../ports/unit-of-work.js";
import { ConflictError, NotFoundError } from "../../domain/errors/domain-error.js";
import { moneyToCents, formatCents } from "../../domain/value-objects/money.js";
import { parsePositiveTransactionId } from "../../domain/value-objects/points.js";
import {
  TRANSACTION_TYPES,
  assertReversibleTransaction,
  calculateReversalTransition,
} from "../../domain/entities/transaction.js";
import {
  VOUCHER_STATUSES,
  assertVoucherCanBeCancelledOnReversal,
  calculateVoucherRestoration,
} from "../../domain/policies/voucher-policy.js";

/**
 * Use case: atomically reverse an EARN or REDEEM transaction,
 * restoring or cancelling associated vouchers and updating customer balances/tier.
 */
export function makeRefundTransactionUseCase({ unitOfWork, idGenerator }) {
  assertUnitOfWork(unitOfWork);
  if (!idGenerator || typeof idGenerator.uuid !== "function") {
    throw new Error("An idGenerator implementing uuid() is required.");
  }

  return async function refundTransaction({ customerId, transactionId, note }) {
    const targetTxId = parsePositiveTransactionId(transactionId);

    return unitOfWork.run(async ({ customers, transactions, invoices, vouchers }) => {
      const customer = await customers.findByIdForUpdate(customerId);
      if (!customer) throw new NotFoundError("العميل غير موجود.");

      const origTx = targetTxId
        ? await transactions.findByIdAndCustomerForUpdate(targetTxId, customerId)
        : await transactions.findLatestReversibleForUpdate(customerId);
      if (!origTx) {
        throw new NotFoundError("لم يتم العثور على عملية قابلة للعكس لهذا العميل.");
      }
      assertReversibleTransaction(origTx, customerId);

      const existingReversal = await transactions.findReversalByReferenceId(origTx.id);
      if (existingReversal) {
        throw new ConflictError("تم عكس هذه العملية مسبقاً.");
      }

      let invoice = null;
      let restoredVoucherCents = 0n;
      if (origTx.tx_type === TRANSACTION_TYPES.EARN && origTx.invoice_id) {
        invoice = await invoices.findByIdAndCustomerForUpdate(origTx.invoice_id, customerId);
        if (!invoice || invoice.status !== "COMPLETED") {
          throw new ConflictError("الفاتورة غير متاحة للمرتجع أو سبق إرجاعها.");
        }
        const applications = await vouchers.findApplicationsByInvoiceForUpdate(invoice.id);
        for (const application of applications) {
          const restored = calculateVoucherRestoration(application);
          if (!restored) continue;
          await vouchers.updateBalanceAndStatus({
            voucherId: application.voucher_id,
            remainingValueLyd: formatCents(restored.nextCents),
            status: restored.nextStatus,
          });
          await vouchers.markApplicationRefunded(application.id);
          await vouchers.insertEvent({
            eventId: idGenerator.uuid(),
            voucherId: application.voucher_id,
            customerId,
            eventType: "REFUNDED",
            amountLyd: formatCents(restored.amountCents),
            previousBalanceLyd: formatCents(restored.previousCents),
            newBalanceLyd: formatCents(restored.nextCents),
            invoiceId: invoice.id,
            operationId: "INVOICE_REFUND:" + invoice.id + ":" + application.voucher_id,
            actorRole: "CASHIER",
          });
          restoredVoucherCents += restored.amountCents;
        }
      }

      let cancelledVoucherCents = 0n;
      if (origTx.tx_type === TRANSACTION_TYPES.REDEEM) {
        const issued = await vouchers.findBySourceTransactionForUpdate(origTx.id);
        for (const voucher of issued) {
          assertVoucherCanBeCancelledOnReversal(voucher);
        }
        for (const voucher of issued) {
          const face = moneyToCents(voucher.face_value_lyd);
          await vouchers.updateBalanceAndStatus({
            voucherId: voucher.id,
            remainingValueLyd: "0.00",
            status: VOUCHER_STATUSES.CANCELLED,
          });
          await vouchers.insertEvent({
            eventId: idGenerator.uuid(),
            voucherId: voucher.id,
            customerId,
            eventType: "CANCELLED",
            amountLyd: formatCents(face),
            previousBalanceLyd: formatCents(face),
            newBalanceLyd: "0.00",
            invoiceId: null,
            operationId: "REDEEM_REFUND:" + origTx.id + ":" + voucher.id,
            actorRole: "CASHIER",
          });
          cancelledVoucherCents += face;
        }
      }

      const { reversalDelta, nextPoints, nextSpentCents, nextTier } =
        calculateReversalTransition(customer, origTx);

      const updatedCustomer = await customers.updateBalanceAndTier({
        customerId,
        points: nextPoints,
        totalSpentLyd: formatCents(nextSpentCents),
        tier: nextTier,
      });

      const refundNote = String(note || "").trim() ||
        ("عكس عملية #" + origTx.id + " (" + origTx.tx_type + ")");
      const refundTx = await transactions.insertRefund({
        customerId,
        amountLyd: formatCents(moneyToCents(origTx.amount_lyd)),
        pointsDelta: reversalDelta,
        note: refundNote,
        referenceTxId: origTx.id,
        invoiceId: origTx.invoice_id || null,
      });

      if (invoice) {
        await invoices.markRefunded(invoice.id);
        await invoices.insertInvoiceRefund({
          invoiceId: invoice.id,
          refundTransactionId: refundTx.id,
          operationId: idGenerator.uuid(),
          collectedRefundedLyd: formatCents(moneyToCents(invoice.amount_collected_lyd)),
          voucherRestoredLyd: formatCents(restoredVoucherCents),
          createdBy: "CASHIER",
        });
      }

      return {
        customer: updatedCustomer,
        reversedPoints: reversalDelta,
        reversedTxId: origTx.id,
        restoredVoucherLyd: Number(restoredVoucherCents) / 100,
        cancelledVoucherLyd: Number(cancelledVoucherCents) / 100,
        transaction: refundTx,
      };
    });
  };
}
