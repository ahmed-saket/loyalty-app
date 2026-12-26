/**
 * Pure money value-object helpers using BigInt cents arithmetic
 * to eliminate IEEE-754 floating-point drift on LYD amounts.
 */
export const MONEY_SCALE = 100n;
export const MAX_MONEY_CENTS = 99999999999999n;

export function decimalToScaled(value, scaleDigits, fieldName = "value") {
  let raw;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(fieldName + " must be finite.");
    raw = value.toFixed(Math.min(10, scaleDigits + 2)).replace(/0+$/, "").replace(/\.$/, "");
  } else {
    raw = String(value ?? "").trim();
  }
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) throw new Error(fieldName + " is not a valid decimal.");
  const negative = match[1] === "-";
  const whole = BigInt(match[2]);
  const fraction = match[3] || "";
  const kept = (fraction + "0".repeat(scaleDigits)).slice(0, scaleDigits);
  let scaled = whole * (10n ** BigInt(scaleDigits)) + BigInt(kept || "0");
  if (fraction.length > scaleDigits && Number(fraction[scaleDigits]) >= 5) scaled += 1n;
  return negative ? -scaled : scaled;
}

export function moneyToCents(value) {
  return decimalToScaled(value, 2, "amount");
}

export function parseStrictMoneyCents(value) {
  const raw = typeof value === "number"
    ? (Number.isFinite(value) ? value.toFixed(2) : "")
    : String(value ?? "").trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(raw);
  if (!match) throw new Error("قيمة مالية غير صالحة.");
  const cents = BigInt(match[2]) * MONEY_SCALE + BigInt((match[3] || "").padEnd(2, "0"));
  return match[1] ? -cents : cents;
}

export function formatCents(cents) {
  const negative = cents < 0n;
  const absolute = negative ? -cents : cents;
  return (negative ? "-" : "") + (absolute / MONEY_SCALE).toString() + "." +
    String(absolute % MONEY_SCALE).padStart(2, "0");
}

export function centsToNumber(cents) {
  const value = Number(cents) / 100;
  if (!Number.isFinite(value)) throw new Error("Money value is outside the supported range.");
  return value;
}

export function roundMoney(value) {
  return centsToNumber(moneyToCents(value));
}

export function isValidPositiveMoneyCents(cents) {
  return cents > 0n && cents <= MAX_MONEY_CENTS;
}
