/**
 * Neon / PostgreSQL transaction ledger repository adapter.
 * Satisfies the application transaction-repository port.
 */
export function createNeonTransactionRepository(query) {
  return {
    async findByOperationId(operationId) {
      const res = await query(
        "SELECT id, customer_id, tx_type, amount_lyd, points_delta, note, operation_id, reference_tx_id, invoice_id, created_at " +
        "FROM transactions WHERE operation_id = $1",
        [operationId]
      );
      return res.rows[0] || null;
    },

    async findByIdAndCustomerForUpdate(transactionId, customerId) {
      const res = await query(
        "SELECT id,customer_id,tx_type,amount_lyd,points_delta,invoice_id FROM transactions " +
        "WHERE id=$1 AND customer_id=$2 FOR UPDATE",
        [transactionId, customerId]
      );
      return res.rows[0] || null;
    },

    async findLatestReversibleForUpdate(customerId) {
      const res = await query(
        "SELECT id,customer_id,tx_type,amount_lyd,points_delta,invoice_id FROM transactions " +
        "WHERE customer_id=$1 AND tx_type IN ('EARN','REDEEM') " +
        "ORDER BY id DESC LIMIT 1 FOR UPDATE",
        [customerId]
      );
      return res.rows[0] || null;
    },

    async findReversalByReferenceId(referenceTxId) {
      const res = await query(
        "SELECT id FROM transactions WHERE reference_tx_id=$1 LIMIT 1",
        [referenceTxId]
      );
      return res.rows[0] || null;
    },

    async insertEarn({ customerId, amountLyd, pointsDelta, note, operationId, invoiceId = null }) {
      if (invoiceId !== null) {
        const res = await query(
          "INSERT INTO transactions (customer_id,tx_type,amount_lyd,points_delta,note,operation_id,invoice_id) " +
          "VALUES ($1,'EARN',$2::numeric,$3,$4,$5,$6) " +
          "RETURNING id,customer_id,tx_type,amount_lyd,points_delta,note,operation_id,invoice_id,created_at",
          [customerId, amountLyd, pointsDelta, note, operationId, invoiceId]
        );
        return res.rows[0] || null;
      }
      const res = await query(
        "INSERT INTO transactions (customer_id, tx_type, amount_lyd, points_delta, note, operation_id) " +
        "VALUES ($1, 'EARN', $2::numeric, $3, $4, $5) " +
        "ON CONFLICT (operation_id) WHERE operation_id IS NOT NULL DO NOTHING " +
        "RETURNING id, customer_id, tx_type, amount_lyd, points_delta, note, operation_id, created_at",
        [customerId, amountLyd, pointsDelta, note, operationId]
      );
      return res.rows[0] || null;
    },

    async insertRedeem({ customerId, amountLyd, pointsDelta, note, operationId }) {
      const res = await query(
        "INSERT INTO transactions (customer_id, tx_type, amount_lyd, points_delta, note, operation_id) " +
        "VALUES ($1, 'REDEEM', $2::numeric, $3, $4, $5) " +
        "ON CONFLICT (operation_id) WHERE operation_id IS NOT NULL DO NOTHING " +
        "RETURNING id, customer_id, tx_type, amount_lyd, points_delta, note, operation_id, created_at",
        [customerId, amountLyd, pointsDelta, note, operationId]
      );
      return res.rows[0] || null;
    },

    async insertBonus({ customerId, pointsDelta, note, operationId }) {
      const res = await query(
        "INSERT INTO transactions(customer_id,tx_type,amount_lyd,points_delta,note,operation_id) " +
        "VALUES ($1,'BONUS',0,$2,$3,$4) " +
        "RETURNING id,customer_id,tx_type,amount_lyd,points_delta,note,operation_id,created_at",
        [customerId, pointsDelta, note, operationId]
      );
      return res.rows[0] || null;
    },

    async insertRefund({ customerId, amountLyd, pointsDelta, note, referenceTxId, invoiceId = null }) {
      try {
        const res = await query(
          "INSERT INTO transactions (customer_id,tx_type,amount_lyd,points_delta,note,reference_tx_id,invoice_id) " +
          "VALUES ($1,'REFUND',$2::numeric,$3,$4,$5,$6) " +
          "RETURNING id,customer_id,tx_type,amount_lyd,points_delta,note,reference_tx_id,invoice_id,created_at",
          [customerId, amountLyd, pointsDelta, note, referenceTxId, invoiceId]
        );
        return res.rows[0] || null;
      } catch (err) {
        if (err && err.code === "23505") {
          throw Object.assign(new Error("تم عكس هذه العملية مسبقاً."), { status: 409 });
        }
        if (err && err.code === "23514") {
          throw Object.assign(
            new Error("قيد قاعدة البيانات يمنع تسجيل المرتجع (REFUND). يرجى التحقق من ترحيلات قاعدة البيانات."),
            { status: 503 }
          );
        }
        throw err;
      }
    },

    async listRecentByCustomer(customerId, limit = 20) {
      const res = await query(
        "SELECT id,tx_type,amount_lyd,points_delta,note,reference_tx_id,created_at " +
        "FROM transactions WHERE customer_id=$1 ORDER BY id DESC LIMIT $2",
        [customerId, limit]
      );
      return res.rows;
    },
  };
}
