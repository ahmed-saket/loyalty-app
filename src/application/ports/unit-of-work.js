/**
 * Application port for atomic transactional execution.
 *
 * Implementations must begin a transaction, execute the callback with
 * transaction-scoped repositories (`{ customers, transactions, invoices, vouchers }`),
 * commit on resolve, and roll back on rejection.
 */
export function assertUnitOfWork(unitOfWork) {
  if (!unitOfWork || typeof unitOfWork.run !== "function") {
    throw new Error("A unit of work implementing run(fn) is required.");
  }
  return unitOfWork;
}
