/**
 * Neon / PostgreSQL sales invoice repository adapter.
 * Satisfies the application invoice-repository port.
 */
export function createNeonInvoiceRepository(query) {
  return {
    async findByOperationIdForUpdate(operationId) {
      const res = await query(
        "SELECT * FROM sales_invoices WHERE operation_id=$1 FOR UPDATE",
        [operationId]
      );
      return res.rows[0] || null;
    },

    async findByIdAndCustomerForUpdate(invoiceId, customerId) {
      const res = await query(
        "SELECT * FROM sales_invoices WHERE id=$1 AND customer_id=$2 FOR UPDATE",
        [invoiceId, customerId]
      );
      return res.rows[0] || null;
    },

    async insertInvoice({
      invoiceNumber,
      operationId,
      customerId,
      subtotalLyd,
      discountLyd,
      voucherDiscountLyd,
      voucherCode,
      pointsMultiplier,
      eligiblePurchaseLyd,
      paymentMethod,
      note,
    }) {
      const res = await query(
        "INSERT INTO sales_invoices (invoice_number,operation_id,customer_id,subtotal_lyd,discount_lyd," +
        "voucher_discount_lyd,voucher_code,points_multiplier,eligible_purchase_lyd,amount_due_lyd," +
        "amount_collected_lyd,payment_method,note,status) " +
        "VALUES ($1,$2,$3,$4::numeric,$5::numeric,$6::numeric,$7,$8,$9::numeric,$9::numeric,$9::numeric,$10,$11,'COMPLETED') " +
        "RETURNING *",
        [
          invoiceNumber,
          operationId,
          customerId,
          subtotalLyd,
          discountLyd,
          voucherDiscountLyd,
          voucherCode,
          pointsMultiplier,
          eligiblePurchaseLyd,
          paymentMethod,
          note,
        ]
      );
      return res.rows[0] || null;
    },

    async insertPayment({ invoiceId, amountLyd, paymentMethod, recordedBy = "CASHIER" }) {
      await query(
        "INSERT INTO invoice_payments (invoice_id,amount_lyd,payment_method,recorded_by) " +
        "VALUES ($1,$2::numeric,$3,$4)",
        [invoiceId, amountLyd, paymentMethod, recordedBy]
      );
    },

    async markRefunded(invoiceId) {
      await query("UPDATE sales_invoices SET status='REFUNDED' WHERE id=$1", [invoiceId]);
    },

    async insertInvoiceRefund({
      invoiceId,
      refundTransactionId,
      operationId,
      collectedRefundedLyd,
      voucherRestoredLyd,
      createdBy = "CASHIER",
    }) {
      await query(
        "INSERT INTO invoice_refunds (invoice_id,refund_transaction_id,operation_id,collected_refunded_lyd,voucher_restored_lyd,created_by) " +
        "VALUES ($1,$2,$3,$4::numeric,$5::numeric,$6)",
        [invoiceId, refundTransactionId, operationId, collectedRefundedLyd, voucherRestoredLyd, createdBy]
      );
    },
  };
}
