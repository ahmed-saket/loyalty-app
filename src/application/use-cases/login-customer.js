import {
  ConflictError,
  DomainError,
  UnauthorizedError,
  ValidationError,
} from "../../domain/errors/domain-error.js";
import {
  normalizePhone,
  phoneCandidates,
  isCustomerPinValid,
  normalizeCustomerPin,
} from "../../domain/entities/customer.js";

/**
 * Use case: authenticate a customer using phone + 6-digit PIN with rate limiting
 * and legacy PIN-enrollment detection.
 */
export function makeLoginCustomerUseCase({
  customerRepository,
  passwordVerifier,
  rateLimiter,
  qrEnsurer,
}) {
  if (!customerRepository || typeof customerRepository.findByPhones !== "function") {
    throw new Error("customerRepository implementing findByPhones() is required.");
  }
  if (!passwordVerifier || typeof passwordVerifier.verifyPinHash !== "function") {
    throw new Error("passwordVerifier implementing verifyPinHash() is required.");
  }
  if (!rateLimiter || typeof rateLimiter.reserve !== "function" || typeof rateLimiter.release !== "function") {
    throw new Error("rateLimiter implementing reserve() and release() is required.");
  }

  return async function loginCustomer({ rawPhone, rawPin, clientIp }) {
    const phone = normalizePhone(rawPhone);
    const candidates = phoneCandidates(rawPhone);
    const pin = normalizeCustomerPin(rawPin);
    if (!phone || !candidates.length || !isCustomerPinValid(pin)) {
      throw new ValidationError("يرجى إدخال رقم الهاتف ورمز PIN المكوّن من 6 أرقام.");
    }

    const reservation = await rateLimiter.reserve(clientIp, phone);
    if (!reservation.allowed) {
      throw new DomainError(
        "تم قفل المحاولة مؤقتاً. يرجى المحاولة بعد " + reservation.retryAfterSeconds + " ثانية.",
        { status: 429, code: "RATE_LIMITED" }
      );
    }

    const rows = await customerRepository.findByPhones(candidates);
    if (rows.length !== 1) {
      throw new UnauthorizedError("تعذر تسجيل الدخول. تحقق من رقم الهاتف ورمز PIN.");
    }
    const existing = rows[0];
    if (!existing.customer_pin_hash || !existing.customer_pin_salt) {
      throw new DomainError(
        "لم يتم إعداد PIN لهذا الحساب القديم. اطلب رمز تفعيل لمرة واحدة من الكاشير.",
        { status: 428, code: "PIN_ENROLLMENT_REQUIRED", meta: { requires_pin_enrollment: true } }
      );
    }
    if (existing.customer_pin_version !== "PBKDF2-SHA256-100000-v1") {
      throw new ConflictError("إصدار حماية PIN غير مدعوم. يرجى مراجعة الكاشير لإعادة ضبط الرمز.");
    }

    const verified = await passwordVerifier.verifyPinHash(
      pin,
      existing.customer_pin_salt,
      existing.customer_pin_hash
    );
    if (!verified) {
      throw new UnauthorizedError("تعذر تسجيل الدخول. تحقق من رقم الهاتف ورمز PIN.");
    }

    await rateLimiter.release(reservation);
    const ensured = typeof qrEnsurer === "function"
      ? await qrEnsurer(existing.id, "CUSTOMER_LOGIN")
      : null;
    return { customer: { ...existing, ...(ensured || {}) } };
  };
}
