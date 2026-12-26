/**
 * Customer repository port contract.
 * Implementations live in src/infrastructure/persistence/.
 */
export const CUSTOMER_REPOSITORY_METHODS = Object.freeze([
  "findByIdForUpdate",
  "findByPhonesForUpdate",
  "findByPhones",
  "findById",
  "insertCustomer",
  "updateBalanceAndTier",
  "addBonusPointsAndTier",
  "recordQrHistory",
  "recordPinAudit",
  "getShopDate",
  "updatePin",
  "consumePinEnrollment",
  "updateQrState",
]);

export function assertCustomerRepository(repo) {
  if (!repo) throw new Error("Customer repository is required.");
  for (const method of ["findByIdForUpdate", "updateBalanceAndTier"]) {
    if (typeof repo[method] !== "function") {
      throw new Error(`Customer repository is missing method: ${method}`);
    }
  }
  return repo;
}
