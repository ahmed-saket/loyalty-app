/**
 * Voucher repository port contract.
 */
export const VOUCHER_REPOSITORY_METHODS = Object.freeze([
  "findByCodeAndCustomerForUpdate",
  "findByIssueOperation",
  "findBySourceTransactionForUpdate",
  "findApplicationsByInvoiceForUpdate",
  "listByCustomer",
  "insertIssuedVoucher",
  "updateBalanceAndStatus",
  "markApplicationRefunded",
  "insertApplication",
  "insertEvent",
  "cancelRemainingValueByManager",
]);

export function assertVoucherRepository(repo) {
  if (!repo) throw new Error("Voucher repository is required.");
  for (const method of ["insertIssuedVoucher", "insertEvent", "updateBalanceAndStatus"]) {
    if (typeof repo[method] !== "function") {
      throw new Error(`Voucher repository is missing method: ${method}`);
    }
  }
  return repo;
}
