/**
 * Transaction ledger repository port contract.
 */
export const TRANSACTION_REPOSITORY_METHODS = Object.freeze([
  "findByOperationId",
  "findByIdAndCustomerForUpdate",
  "findLatestReversibleForUpdate",
  "findReversalByReferenceId",
  "insertEarn",
  "insertRedeem",
  "insertBonus",
  "insertRefund",
  "listRecentByCustomer",
]);

export function assertTransactionRepository(repo) {
  if (!repo) throw new Error("Transaction repository is required.");
  for (const method of ["findByOperationId", "insertEarn", "insertRedeem", "insertRefund"]) {
    if (typeof repo[method] !== "function") {
      throw new Error(`Transaction repository is missing method: ${method}`);
    }
  }
  return repo;
}
