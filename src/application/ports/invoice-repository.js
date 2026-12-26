/**
 * Sales invoice repository port contract.
 */
export const INVOICE_REPOSITORY_METHODS = Object.freeze([
  "findByOperationIdForUpdate",
  "findByIdAndCustomerForUpdate",
  "insertInvoice",
  "insertPayment",
  "markRefunded",
  "insertInvoiceRefund",
]);

export function assertInvoiceRepository(repo) {
  if (!repo) throw new Error("Invoice repository is required.");
  for (const method of ["findByOperationIdForUpdate", "insertInvoice"]) {
    if (typeof repo[method] !== "function") {
      throw new Error(`Invoice repository is missing method: ${method}`);
    }
  }
  return repo;
}
