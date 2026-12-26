/**
 * Neon / PostgreSQL shopping voucher repository adapter.
 * Satisfies the application voucher-repository port.
 */
export function createNeonVoucherRepository(query) {
  return {
    async findByCodeAndCustomerForUpdate(voucherCode, customerId) {
      const res = await query(
        "SELECT * FROM vouchers WHERE voucher_code=$1 AND customer_id=$2 FOR UPDATE",
        [voucherCode, customerId]
      );
      return res.rows[0] || null;
    },

    async findByIssueOperation(operationId) {
      const res = await query(
        "SELECT id,voucher_code,face_value_lyd,remaining_value_lyd,status FROM vouchers " +
        "WHERE issue_operation_id=$1 ORDER BY issue_ordinal",
        [operationId]
      );
      return res.rows;
    },

    async findBySourceTransactionForUpdate(sourceTransactionId) {
      const res = await query(
        "SELECT id,voucher_code,face_value_lyd,remaining_value_lyd,status FROM vouchers " +
        "WHERE source_transaction_id=$1 FOR UPDATE",
        [sourceTransactionId]
      );
      return res.rows;
    },

    async findApplicationsByInvoiceForUpdate(invoiceId) {
      const res = await query(
        "SELECT va.id,va.voucher_id,va.amount_lyd,va.refunded_lyd,v.remaining_value_lyd," +
        "v.face_value_lyd,v.status FROM voucher_applications va " +
        "JOIN vouchers v ON v.id=va.voucher_id WHERE va.invoice_id=$1 FOR UPDATE OF va,v",
        [invoiceId]
      );
      return res.rows;
    },

    async listByCustomer(customerId, limit = 100) {
      const res = await query(
        "SELECT id,voucher_code,face_value_lyd,remaining_value_lyd,status,issued_at " +
        "FROM vouchers WHERE customer_id=$1 ORDER BY issued_at DESC,id DESC LIMIT $2",
        [customerId, limit]
      );
      return res.rows;
    },

    async insertIssuedVoucher({
      id,
      voucherCode,
      customerId,
      sourceTransactionId,
      issueOperationId,
      issueOrdinal,
      pointsConverted = 200,
      faceValueLyd = 100,
      remainingValueLyd = 100,
      status = "AVAILABLE",
      issuedBy = "CASHIER",
    }) {
      const res = await query(
        "INSERT INTO vouchers (id,voucher_code,customer_id,source_transaction_id,issue_operation_id,issue_ordinal," +
        "points_converted,face_value_lyd,remaining_value_lyd,status,issued_by) " +
        "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) " +
        "RETURNING id,voucher_code,face_value_lyd,remaining_value_lyd,status,issued_at",
        [
          id,
          voucherCode,
          customerId,
          sourceTransactionId,
          issueOperationId,
          issueOrdinal,
          pointsConverted,
          faceValueLyd,
          remainingValueLyd,
          status,
          issuedBy,
        ]
      );
      return res.rows[0] || null;
    },

    async updateBalanceAndStatus({ voucherId, remainingValueLyd, status }) {
      await query(
        "UPDATE vouchers SET remaining_value_lyd=$1::numeric,status=$2 WHERE id=$3",
        [remainingValueLyd, status, voucherId]
      );
    },

    async markApplicationRefunded(applicationId) {
      await query("UPDATE voucher_applications SET refunded_lyd=amount_lyd WHERE id=$1", [applicationId]);
    },

    async insertApplication({ voucherId, invoiceId, amountLyd, operationId, createdBy = "CASHIER" }) {
      await query(
        "INSERT INTO voucher_applications (voucher_id,invoice_id,amount_lyd,operation_id,created_by) " +
        "VALUES ($1,$2,$3::numeric,$4,$5)",
        [voucherId, invoiceId, amountLyd, operationId, createdBy]
      );
    },

    async insertEvent({
      eventId,
      voucherId,
      customerId,
      eventType,
      amountLyd,
      previousBalanceLyd,
      newBalanceLyd,
      invoiceId = null,
      operationId,
      actorRole = "CASHIER",
    }) {
      await query(
        "INSERT INTO voucher_events (event_id,voucher_id,customer_id,event_type,amount_lyd," +
        "previous_balance_lyd,new_balance_lyd,invoice_id,operation_id,actor_role) " +
        "VALUES ($1,$2,$3,$4,$5::numeric,$6::numeric,$7::numeric,$8,$9,$10)",
        [
          eventId,
          voucherId,
          customerId,
          eventType,
          amountLyd,
          previousBalanceLyd,
          newBalanceLyd,
          invoiceId,
          operationId,
          actorRole,
        ]
      );
    },

    async cancelRemainingValueByManager({ voucherId, eventId, reason }) {
      const res = await query(
        "WITH prior AS (" +
        " SELECT id,customer_id,remaining_value_lyd FROM vouchers WHERE id=$1::uuid FOR UPDATE" +
        "), changed AS (" +
        " UPDATE vouchers v SET status='CANCELLED',remaining_value_lyd=0 " +
        " FROM prior p WHERE v.id=p.id AND v.status IN ('AVAILABLE','PARTIALLY_USED') " +
        " AND p.remaining_value_lyd>0 RETURNING v.id,v.customer_id" +
        "), event_insert AS (" +
        " INSERT INTO voucher_events(event_id,voucher_id,customer_id,event_type,amount_lyd," +
        " previous_balance_lyd,new_balance_lyd,operation_id,actor_role,actor_ref,reason) " +
        " SELECT $2::uuid,p.id,p.customer_id,'CANCELLED',p.remaining_value_lyd," +
        " p.remaining_value_lyd,0,'VOUCHER_MANAGER_CANCEL:'||p.id::text,'MANAGER','MANAGER',$3 " +
        " FROM prior p JOIN changed c ON c.id=p.id RETURNING id" +
        "), audit_insert AS (" +
        " INSERT INTO manager_audit_events(event_type,report_type,filter_summary,row_count,actor_role) " +
        " SELECT 'VOUCHER_CORRECTION','vouchers',jsonb_build_object('voucher_id',$1::text,'reason',$3),1,'MANAGER' " +
        " FROM event_insert RETURNING id" +
        ") " +
        " SELECT c.id,p.customer_id,p.remaining_value_lyd AS cancelled_value_lyd " +
        " FROM changed c JOIN prior p ON p.id=c.id",
        [voucherId, eventId, reason]
      );
      return res.rows[0] || null;
    },
  };
}
