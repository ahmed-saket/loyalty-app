import { ValidationError } from "../errors/domain-error.js";
import { moneyToCents } from "../value-objects/money.js";
import { safePointsInteger } from "../value-objects/points.js";

/**
 * Pure loyalty earning and promotional bonus policy.
 */
export const ELIGIBLE_LYD_PER_POINT = 5;
export const JANUARY_2027_REGISTRATION_BONUS_POINTS = 25;

export function isJanuary2027RegistrationBonusEligible(shopDate) {
  const date = String(shopDate || "");
  return /^2027-01-(?:0[1-9]|[12]\d|3[01])$/.test(date);
}

export function calculateEarnedPoints(amountLyd, _pointsPerLyd = null, multiplier = 1) {
  const amountCents = moneyToCents(amountLyd);
  if (amountCents < 0n) {
    throw new ValidationError("قيمة الشراء لا يمكن أن تكون سالبة.");
  }
  const multiplierValue = Number(multiplier) === 2 ? 2n : 1n;
  // Only complete 5 LYD blocks earn points. Fractions are discarded per invoice;
  // no cross-invoice remainder is carried forward.
  const completeBlocks = amountCents / 500n;
  return safePointsInteger(completeBlocks * multiplierValue);
}

export function normalizePointsMultiplier(multiplier) {
  return Number(multiplier) === 2 ? 2 : 1;
}
