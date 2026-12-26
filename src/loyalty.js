import { computeTier } from "./domain/policies/tier-policy.js";
import {
  ELIGIBLE_LYD_PER_POINT,
  JANUARY_2027_REGISTRATION_BONUS_POINTS,
  isJanuary2027RegistrationBonusEligible,
  calculateEarnedPoints,
} from "./domain/policies/loyalty-policy.js";
import {
  POINTS_PER_SHOPPING_VOUCHER,
  SHOPPING_VOUCHER_VALUE_LYD,
} from "./domain/policies/voucher-policy.js";
import { roundMoney } from "./domain/value-objects/money.js";
import { createRepositoryUnitOfWork } from "./infrastructure/persistence/neon/postgres-unit-of-work.js";
import { generateUuid, generateVoucherCode } from "./infrastructure/security/cryptography-adapter.js";
import { makeEarnPointsUseCase } from "./application/use-cases/earn-points.js";
import { makeRedeemPointsUseCase } from "./application/use-cases/redeem-points.js";
import { makeRefundTransactionUseCase } from "./application/use-cases/refund-transaction.js";

/**
 * Compatibility facade preserving the established `src/loyalty.js` exports
 * while delegating all business rules and orchestration to the Clean
 * Architecture domain, application, and infrastructure layers.
 */
export {
  computeTier,
  roundMoney,
  ELIGIBLE_LYD_PER_POINT,
  JANUARY_2027_REGISTRATION_BONUS_POINTS,
  isJanuary2027RegistrationBonusEligible,
  calculateEarnedPoints,
  POINTS_PER_SHOPPING_VOUCHER,
  SHOPPING_VOUCHER_VALUE_LYD,
};

const idGenerator = { uuid: generateUuid };

export async function applyEarnTransaction(txRunner, params) {
  const earnPoints = makeEarnPointsUseCase({ unitOfWork: createRepositoryUnitOfWork(txRunner) });
  return earnPoints(params);
}

export async function applyRedeemTransaction(txRunner, params) {
  const redeemPoints = makeRedeemPointsUseCase({
    unitOfWork: createRepositoryUnitOfWork(txRunner),
    idGenerator,
    voucherCodeGenerator: generateVoucherCode,
  });
  return redeemPoints(params);
}

export async function applyRefundReversal(txRunner, params) {
  const refundTransaction = makeRefundTransactionUseCase({
    unitOfWork: createRepositoryUnitOfWork(txRunner),
    idGenerator,
  });
  return refundTransaction(params);
}
