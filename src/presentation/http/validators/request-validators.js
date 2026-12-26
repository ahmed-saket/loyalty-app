export async function parseJsonBody(request) {
  return request.json().catch(() => ({}));
}

export function parsePositiveAmount(rawValue, maxAmount = 1000000) {
  const raw = String(rawValue ?? "").trim();
  const amount = Number(raw);
  if (!raw || !Number.isFinite(amount) || amount <= 0 || amount > maxAmount) {
    return null;
  }
  return { raw, amount };
}

export function parsePositiveInteger(rawValue) {
  const raw = String(rawValue ?? "").trim();
  const num = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(num) || num <= 0) return null;
  return num;
}

export function parseOptionalTransactionId(rawValue) {
  const raw = rawValue === undefined || rawValue === null ? "" : String(rawValue).trim();
  if (raw === "") return { ok: true, value: undefined };
  const parsed = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return { ok: false, error: "رقم العملية غير صالح." };
  }
  return { ok: true, value: parsed };
}
