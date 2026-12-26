import {
  normalizePhone,
  phoneCandidates,
  isCustomerPinValid,
  normalizeCustomerPin,
  serializeCustomer,
} from "../../../domain/entities/customer.js";
import { jsonResponse } from "../responses/http-responses.js";
import { parseJsonBody } from "../validators/request-validators.js";
import { checkAndIncrementRegRateLimit } from "../../../qr.js";

async function loadCustomerTransactions(container, customerId) {
  try {
    return await container.repositories.transactions.listRecentByCustomer(customerId, 20);
  } catch (error) {
    // History is supplementary: never turn a valid login/session into an auth failure.
    console.error(JSON.stringify({
      event: "customer_history_load_failed",
      message: error instanceof Error ? error.message : String(error),
    }));
    return [];
  }
}

export function createCustomerController(container) {
  const { sql, txRunner, sessions, crypto, useCases, repositories, getClientIp } = container;

  return {
    async register(request, isHttps) {
      const ipKey = getClientIp(request);
      const rate = await checkAndIncrementRegRateLimit(sql, ipKey);
      if (!rate.allowed) {
        return jsonResponse(
          { error: "تم تجاوز الحد المسموح. يرجى المحاولة بعد " + rate.retryAfterSeconds + " ثانية." },
          429
        );
      }
      const body = await parseJsonBody(request);
      try {
        const result = await useCases.registerCustomer({
          fullName: body.full_name,
          rawPhone: body.phone,
          email: body.email,
          dateOfBirth: body.date_of_birth,
          pin: body.pin,
          pinConfirmation: body.pin_confirmation,
          acceptTerms: body.accept_terms,
        });
        const session = await sessions.customer.create(result.customer.id, isHttps);
        const txs = await loadCustomerTransactions(container, result.customer.id);
        return jsonResponse({
          customer: serializeCustomer(result.customer, { scope: "customer" }),
          transactions: txs,
          registration_bonus_points: result.bonusPoints,
          message: result.bonusPoints
            ? "تم التسجيل بنجاح وإضافة هدية التسجيل: 25 نقطة."
            : "تم التسجيل بنجاح وإصدار بطاقة العضوية.",
        }, 201, { "Set-Cookie": session.cookie });
      } catch (err) {
        if (err.status) return jsonResponse({ error: err.message }, err.status);
        if (err.code === "23505" && err.constraint === "customers_phone_key") {
          return jsonResponse({ error: "هذا الرقم مسجل مسبقاً. استخدم تسجيل الدخول بدلاً من إنشاء سجل جديد." }, 409);
        }
        console.error(JSON.stringify({ event: "customer_registration_error", message: err.message }));
        return jsonResponse({ error: "تعذر إتمام التسجيل. يرجى المحاولة مجدداً." }, 500);
      }
    },

    async login(request, isHttps) {
      const body = await parseJsonBody(request);
      try {
        const result = await useCases.loginCustomer({
          rawPhone: body.phone,
          rawPin: body.pin,
          clientIp: getClientIp(request),
        });
        const session = await sessions.customer.create(result.customer.id, isHttps);
        const txs = await loadCustomerTransactions(container, result.customer.id);
        return jsonResponse(
          { customer: serializeCustomer(result.customer, { scope: "customer" }), transactions: txs },
          200,
          { "Set-Cookie": session.cookie }
        );
      } catch (err) {
        if (err.status) {
          return jsonResponse({ error: err.message, ...(err.meta || {}) }, err.status);
        }
        console.error(JSON.stringify({ event: "customer_login_error", message: err.message }));
        return jsonResponse({ error: "تعذر تسجيل الدخول. يرجى المحاولة مجدداً." }, 500);
      }
    },

    async enrollPin(request, isHttps) {
      const body = await parseJsonBody(request);
      const phone = normalizePhone(body.phone);
      const pin = normalizeCustomerPin(body.pin);
      const pinConfirmation = normalizeCustomerPin(body.pin_confirmation);
      const enrollmentCode = String(body.enrollment_code || "").trim().toLowerCase();
      if (!phone || !/^[0-9a-f]{48}$/.test(enrollmentCode) ||
          !isCustomerPinValid(pin) || pin !== pinConfirmation) {
        return jsonResponse({ error: "رقم الهاتف أو رمز التفعيل أو PIN غير صالح." }, 400);
      }
      const rate = await sessions.customer.reservePinAttempt(getClientIp(request), phone);
      if (!rate.allowed) return jsonResponse({ error: "تم قفل المحاولة مؤقتاً." }, 429);
      const candidates = phoneCandidates(phone);
      const { saltHex: newSalt, hashHex: newHash } = await crypto.hashPin(pin);
      try {
        const customer = await container.unitOfWork.run(async ({ customers }) => {
          const matches = await customers.findByPhonesForUpdate(candidates);
          if (matches.length !== 1) throw Object.assign(new Error("تعذر العثور على حساب مطابق."), { status: 404 });
          const row = matches[0];
          const tokenHash = await crypto.sha256Hex(enrollmentCode);
          const consumed = await customers.consumePinEnrollment({ tokenHash, customerId: row.id });
          if (!consumed) throw Object.assign(new Error("رمز التفعيل غير صالح أو انتهت صلاحيته."), { status: 403 });
          const action = row.customer_pin_hash ? "RESET" : "FIRST_ENROLLMENT";
          const updated = await customers.updatePin({
            customerId: row.id,
            pinHash: newHash,
            pinSalt: newSalt,
          });
          await customers.recordPinAudit({
            customerId: row.id,
            action,
            actorRole: "CUSTOMER_WITH_CASHIER_CODE",
          });
          return updated;
        });
        await sessions.customer.releasePinAttempt(rate);
        const session = await sessions.customer.create(customer.id, isHttps);
        return jsonResponse(
          { customer: serializeCustomer(customer, { scope: "customer" }), message: "تم إعداد رمز PIN وتفعيل حسابك بنجاح." },
          200,
          { "Set-Cookie": session.cookie }
        );
      } catch (error) {
        if (error.status) return jsonResponse({ error: error.message }, error.status);
        console.error(JSON.stringify({ event: "customer_pin_enrollment_error", message: error.message }));
        return jsonResponse({ error: "تعذر إعداد PIN. حاول مجدداً." }, 500);
      }
    },

    async getSession(request, isHttps) {
      const session = await sessions.customer.validate(request);
      if (!session.ok) {
        return jsonResponse({ authenticated: false }, 401, {
          "Set-Cookie": sessions.customer.clearCookie({ secure: isHttps }),
        });
      }
      const customer = await repositories.customers.findById(session.customerId);
      if (!customer) {
        return jsonResponse({ authenticated: false }, 401, {
          "Set-Cookie": sessions.customer.clearCookie({ secure: isHttps }),
        });
      }
      const txs = await loadCustomerTransactions(container, session.customerId);
      return jsonResponse({
        authenticated: true,
        customer: serializeCustomer(customer, { scope: "customer" }),
        transactions: txs,
      });
    },

    async logout(request, isHttps) {
      await sessions.customer.destroy(request);
      return jsonResponse({ ok: true }, 200, {
        "Set-Cookie": sessions.customer.clearCookie({ secure: isHttps }),
      });
    },

    async listVouchers(request) {
      const session = await sessions.customer.validate(request);
      if (!session.ok) return jsonResponse({ error: "يرجى تسجيل الدخول." }, 401);
      const vouchers = await useCases.manageVoucher.listCustomerVouchers(session.customerId);
      return jsonResponse({ vouchers });
    },
  };
}
