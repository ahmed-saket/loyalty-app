import { calculateTierProgress } from "../policies/tier-policy.js";

/**
 * Pure customer domain entity helpers, phone normalization,
 * validation rules, and scope-safe serialization.
 */
export function toAsciiDigits(raw = "") {
  return String(raw ?? "")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[０-９]/g, (d) => String(d.charCodeAt(0) - 0xff10));
}

export function normalizePhone(raw = "") {
  const ascii = toAsciiDigits(raw).trim();
  const hasPlus = ascii.startsWith("+");
  const digits = ascii.replace(/\D/g, "");
  if (!digits) return "";

  if (digits.startsWith("00218") && digits.length >= 14) {
    return "0" + digits.slice(5);
  }
  if (digits.startsWith("218") && digits.length >= 12) {
    return "0" + digits.slice(3);
  }
  if (/^9\d{8}$/.test(digits)) {
    return "0" + digits;
  }
  if (/^0[29]\d{8}$/.test(digits)) {
    return digits;
  }
  return hasPlus ? `+${digits}` : digits;
}

export function phoneCandidates(raw = "") {
  const ascii = toAsciiDigits(raw).trim();
  const stripped = ascii.replace(/[^\d+]/g, "");
  const norm = normalizePhone(raw);
  const digits = norm.replace(/\D/g, "");
  const set = new Set();
  if (norm) set.add(norm);
  if (stripped) set.add(stripped);
  if (digits) set.add(digits);
  if (/^0[29]\d{8}$/.test(digits)) {
    set.add(`+218${digits.slice(1)}`);
    set.add(`218${digits.slice(1)}`);
    set.add(`00218${digits.slice(1)}`);
  }
  return Array.from(set).filter(Boolean);
}

export function isValidPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15;
}

export function normalizeCustomerPin(pin) {
  return toAsciiDigits(pin);
}

export function isCustomerPinValid(pin) {
  return /^\d{6}$/.test(normalizeCustomerPin(pin));
}

export function formatMembershipNumber(id) {
  return `ND-${String(Number(id) || 0).padStart(6, "0")}`;
}

export function parseMembershipId(raw = "") {
  const match = /^ND-0*(\d+)$/i.exec(String(raw).trim());
  return match ? Number(match[1]) : null;
}

export function isValidEmail(email) {
  if (!email) return true;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export function isValidDob(dob) {
  if (!dob) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return false;
  const parsed = new Date(`${dob}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  const now = new Date();
  return parsed <= now && parsed.getUTCFullYear() >= 1900;
}

export function serializeCustomer(row, { scope = "staff" } = {}) {
  const { points: _tierPts, ...tierInfo } = calculateTierProgress(row.points);
  const base = {
    membership_number: formatMembershipNumber(row.id),
    full_name: row.full_name,
    points: row.points,
    total_spent_lyd: row.total_spent_lyd,
    tier: row.tier || tierInfo.tier,
    qr_token: row.qr_token,
    qr_status: row.qr_status || "ACTIVE",
    ...tierInfo,
  };
  if (scope === "staff" || scope === "admin") {
    base.phone = row.phone;
  }
  if (scope === "admin") {
    base.email = row.email || null;
    base.date_of_birth = row.date_of_birth || null;
    base.qr_created_at = row.qr_created_at;
    base.qr_revoked_at = row.qr_revoked_at;
  }
  return base;
}
