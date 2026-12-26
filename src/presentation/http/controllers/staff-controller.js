import { isValidPinFormat } from "../../../auth.js";
import { identifyCustomer, serializeCustomer } from "../../../qr.js";
import { jsonResponse } from "../responses/http-responses.js";
import {
  parseJsonBody,
  parseOptionalTransactionId,
  parsePositiveAmount,
  parsePositiveInteger,
} from "../validators/request-validators.js";

export async function requireStaffAuth(request, container, isHttps) {
  const auth = await container.sessions.staff.validate(request);
  if (!auth.authorized) {
    return {
      ok: false,
      response: jsonResponse(
        {
          error: auth.reason === "expired_session"
            ? "انتهت الجلسة بسبب عدم النشاط. يرجى إدخال رمز PIN مجدداً."
            : "غير مصرح. يرجى إدخال رمز PIN للكاشير أولاً.",
          auth_required: true,
        },
        401,
        { "Set-Cookie": container.sessions.staff.buildClearCookie({ secure: isHttps }) }
      ),
    };
  }
  const sessionHeaders = auth.refreshedToken
    ? { "Set-Cookie": container.sessions.staff.buildCookie(auth.refreshedToken, auth.ttlSeconds, { secure: isHttps }) }
    : {};
  return { ok: true, sessionHeaders };
}

export async function requireAdminAuth(request, body, container) {
  const adminIpKey = `admin:${container.getClientIp(request)}`;
  const rate = await container.sessions.admin.reserveAttempt(adminIpKey);
  if (!rate.allowed) {
    return {
      ok: false,
      response: jsonResponse(
        {
          error: `تم إيقاف محاولات المدير مؤقتاً لكثرة الإدخالات الخاطئة. يرجى الانتظار ${rate.retryAfterSeconds} ثانية.`,
          locked: true,
          retry_after_seconds: rate.retryAfterSeconds,
        },
        429
      ),
    };
  }
  const adminCheck = await container.sessions.admin.verifySecret(request, body);
  if (!adminCheck.ok) {
    if (adminCheck.status === 403) {
      const attempt = await container.sessions.admin.recordFailure(adminIpKey, rate.attempt);
      if (attempt.locked) {
        return {
          ok: false,
          response: jsonResponse(
            {
              error: `كلمة مرور المدير غير صحيحة. تم قفل المحاولات لمدة ${Math.ceil(attempt.lockoutSeconds / 60)} دقائق.`,
              locked: true,
              retry_after_seconds: attempt.lockoutSeconds,
            },
            429
          ),
        };
      }
      return {
        ok: false,
        response: jsonResponse(
          {
            error: `${adminCheck.error} المحاولات المتبقية: ${attempt.remainingAttempts}`,
            remaining_attempts: attempt.remainingAttempts,
          },
          403
        ),
      };
    }
    return { ok: false, response: jsonResponse({ error: adminCheck.error }, adminCheck.status) };
  }
  await container.sessions.admin.clearFailures(adminIpKey);
  return { ok: true };
}

export function createStaffController(container) {
  const { sql, sessions, crypto, unitOfWork, repositories, useCases, getClientIp } = container;

  return {
    async sessionStatus(request, isHttps) {
      const auth = await sessions.staff.validate(request);
      const headers = {};
      if (auth.authorized && auth.refreshedToken) {
        headers["Set-Cookie"] = sessions.staff.buildCookie(auth.refreshedToken, auth.ttlSeconds, { secure: isHttps });
      } else if (!auth.authorized && auth.reason === "expired_session") {
        headers["Set-Cookie"] = sessions.staff.buildClearCookie({ secure: isHttps });
      }
      return jsonResponse({
        authenticated: auth.authorized,
        pin_enabled: auth.pinEnabled,
        pin_configured: auth.pinConfigured,
        ttl_seconds: auth.ttlSeconds,
        reason: auth.reason,
      }, 200, headers);
    },

    async verifyPin(request, isHttps) {
      const config = await sessions.staff.getConfig();
      if (!config.pinEnabled) {
        return jsonResponse({
          authenticated: true,
          pin_enabled: false,
          ttl_seconds: config.sessionTtlSeconds,
        });
      }
      if (!config.pinConfigured) {
        return jsonResponse({
          error: "لم يتم تعيين رمز PIN للكاشير بعد. يرجى إنشاؤه من إعدادات المدير.",
          pin_configured: false,
        }, 403);
      }
      const body = await parseJsonBody(request);
      const pin = String(body.pin || "").trim();
      if (!isValidPinFormat(pin)) {
        return jsonResponse({ error: "يرجى إدخال رمز PIN مكون من 4 إلى 8 أرقام." }, 400);
      }
      const ipKey = getClientIp(request);
      const rate = await sessions.staff.reserveAttempt(ipKey);
      if (!rate.allowed) {
        return jsonResponse({
          error: `تم إيقاف المحاولات مؤقتاً لكثرة الإدخالات الخاطئة. يرجى الانتظار ${rate.retryAfterSeconds} ثانية.`,
          locked: true,
          retry_after_seconds: rate.retryAfterSeconds,
        }, 429);
      }
      const valid = await crypto.verifyPinHash(pin, config.pinSalt, config.pinHash);
      if (!valid) {
        const attempt = await sessions.staff.recordFailure(ipKey, rate.attempt);
        if (attempt.locked) {
          return jsonResponse({
            error: `رمز PIN غير صحيح. تم قفل المحاولات لمدة ${Math.ceil(attempt.lockoutSeconds / 60)} دقائق.`,
            locked: true,
            retry_after_seconds: attempt.lockoutSeconds,
          }, 429);
        }
        return jsonResponse({
          error: `رمز PIN غير صحيح. المحاولات المتبقية: ${attempt.remainingAttempts}`,
          remaining_attempts: attempt.remainingAttempts,
        }, 401);
      }
      await sessions.staff.clearFailures(ipKey);
      const session = await sessions.staff.create(config.sessionTtlSeconds);
      return jsonResponse({
        authenticated: true,
        pin_enabled: true,
        ttl_seconds: config.sessionTtlSeconds,
      }, 200, { "Set-Cookie": sessions.staff.buildCookie(session.token, config.sessionTtlSeconds, { secure: isHttps }) });
    },

    async lock(request, isHttps) {
      await sessions.staff.destroy(request);
      return jsonResponse({ locked: true }, 200, { "Set-Cookie": sessions.staff.buildClearCookie({ secure: isHttps }) });
    },

    async adminPin(request, isHttps) {
      const body = await parseJsonBody(request);
      const adminAuth = await requireAdminAuth(request, body, container);
      if (!adminAuth.ok) return adminAuth.response;

      const action = String(body.action || "set").trim();
      const currentConfig = await sessions.staff.getConfig();

      if (action === "toggle") {
        const enabled = Boolean(body.pin_enabled);
        if (enabled && !currentConfig.pinConfigured) {
          return jsonResponse({ error: "لا يمكن تفعيل الحماية قبل تعيين رمز PIN أولاً." }, 400);
        }
        await sql`UPDATE staff_security_config SET pin_enabled = ${enabled}, updated_at = NOW() WHERE id = 1`;
        if (!enabled) await sessions.staff.destroyAll();
        return jsonResponse({
          message: enabled ? "تم تفعيل حماية رمز PIN للكاشير." : "تم إيقاف حماية رمز PIN للكاشير.",
          pin_enabled: enabled,
          pin_configured: currentConfig.pinConfigured,
        });
      }

      if (action === "reset") {
        await sql`UPDATE staff_security_config SET pin_hash = NULL, pin_salt = NULL, updated_at = NOW() WHERE id = 1`;
        await sessions.staff.destroyAll();
        return jsonResponse({
          message: "تم مسح رمز PIN القديم. يرجى تعيين رمز جديد الآن.",
          pin_enabled: currentConfig.pinEnabled,
          pin_configured: false,
        });
      }

      const newPin = String(body.new_pin || "").trim();
      if (!isValidPinFormat(newPin)) {
        return jsonResponse({ error: "يجب أن يتكون رمز PIN الجديد من 4 إلى 8 أرقام." }, 400);
      }
      const rawTtl = body.session_ttl_seconds;
      let ttlSeconds = currentConfig.sessionTtlSeconds;
      if (rawTtl !== undefined && rawTtl !== null && String(rawTtl).trim() !== "") {
        const parsedTtl = Number(rawTtl);
        if (!Number.isFinite(parsedTtl) || parsedTtl <= 0) {
          return jsonResponse({ error: "مهلة الجلسة غير صالحة." }, 400);
        }
        ttlSeconds = Math.max(60, Math.min(86400, Math.floor(parsedTtl)));
      }
      const { saltHex, hashHex } = await crypto.hashPin(newPin);
      await sql`
        UPDATE staff_security_config
        SET pin_hash = ${hashHex}, pin_salt = ${saltHex}, pin_enabled = TRUE,
            session_ttl_seconds = ${ttlSeconds}, updated_at = NOW()
        WHERE id = 1
      `;
      await sessions.staff.destroyAll();
      return jsonResponse({
        message: "تم حفظ رمز PIN الجديد وتفعيل الحماية بنجاح.",
        pin_enabled: true,
        pin_configured: true,
        ttl_seconds: ttlSeconds,
      }, 200, { "Set-Cookie": sessions.staff.buildClearCookie({ secure: isHttps }) });
    },

    async adminQr(request) {
      const body = await parseJsonBody(request);
      const adminAuth = await requireAdminAuth(request, body, container);
      if (!adminAuth.ok) return adminAuth.response;
      const action = String(body.action || "inspect").trim();
      const lookup = await identifyCustomer(sql, {
        qrToken: body.qr_token, query: body.query, phone: body.phone,
        exact: action !== "inspect",
      });
      if (!lookup.ok) return jsonResponse({ error: lookup.error }, lookup.status);

      try {
        const customer = await unitOfWork.run(async ({ customers }) => {
          let current = await customers.findByIdForUpdate(lookup.customer.id);
          if (!current) throw Object.assign(new Error("العميل غير موجود."), { status: 404 });

          if (action === "regenerate") {
            const token = crypto.qrToken();
            current = await customers.updateQrState({
              customerId: current.id, qrToken: token, qrStatus: "ACTIVE", clearRevokedAt: true,
            });
            await customers.recordQrHistory({
              customerId: current.id, qrToken: token, action: "REGENERATED", actorRole: "ADMIN",
            });
            return current;
          }

          if (!current.qr_token) {
            const token = crypto.qrToken();
            current = await customers.updateQrState({
              customerId: current.id, qrToken: token, qrStatus: "ACTIVE", clearRevokedAt: true,
            });
            await customers.recordQrHistory({
              customerId: current.id, qrToken: token, action: "CREATED", actorRole: "ADMIN",
            });
          }

          if (action === "revoke") {
            current = await customers.updateQrState({
              customerId: current.id, qrToken: current.qr_token, qrStatus: "REVOKED", clearRevokedAt: false,
            });
            await customers.recordQrHistory({
              customerId: current.id, qrToken: current.qr_token, action: "REVOKED", actorRole: "ADMIN",
            });
          } else if (action === "reactivate") {
            current = await customers.updateQrState({
              customerId: current.id, qrToken: current.qr_token, qrStatus: "ACTIVE", clearRevokedAt: true,
            });
            await customers.recordQrHistory({
              customerId: current.id, qrToken: current.qr_token, action: "REACTIVATED", actorRole: "ADMIN",
            });
          }
          return current;
        });
        const message = action === "regenerate"
          ? "تم إنشاء رمز QR جديد وإبطال الرمز السابق نهائياً."
          : action === "revoke"
            ? "تم إلغاء رمز QR للعميل."
            : action === "reactivate"
              ? "تم إعادة تفعيل رمز QR للعميل."
              : "تم جلب حالة رمز QR بنجاح.";
        return jsonResponse({ message, customer: serializeCustomer(customer, { scope: "admin" }) });
      } catch (err) {
        return jsonResponse({ error: err.status ? err.message : "تعذر تحديث سجل QR." }, err.status || 500);
      }
    },

    async issueCustomerPinEnrollment(request, isHttps) {
      const guard = await requireStaffAuth(request, container, isHttps);
      if (!guard.ok) return guard.response;
      const body = await parseJsonBody(request);
      const found = await identifyCustomer(sql, { qrToken: body.qr_token, query: body.query, phone: body.phone, exact: true });
      if (!found.ok) return jsonResponse({ error: found.error, qr_status: found.qr_status }, found.status, guard.sessionHeaders);
      const enrollmentCode = sessions.customer.newEnrollmentSecret();
      const tokenHash = await crypto.sha256Hex(enrollmentCode);
      await sql`
        INSERT INTO customer_pin_enrollments(token_hash,customer_id,created_by,expires_at)
        VALUES (${tokenHash},${found.customer.id},'CASHIER',NOW()+INTERVAL '15 minutes')
      `;
      return jsonResponse({
        enrollment_code: enrollmentCode,
        expires_in_seconds: 900,
        message: "اعرض رمز التفعيل للعميل لإعداد PIN جديد. لا يمكن استخدام الرمز مرة أخرى.",
      }, 201, guard.sessionHeaders);
    },

    async identify(request, isHttps) {
      const guard = await requireStaffAuth(request, container, isHttps);
      if (!guard.ok) return guard.response;
      const body = await parseJsonBody(request);
      const found = await identifyCustomer(sql, {
        qrToken: body.qr_token, query: body.query, phone: body.phone,
      });
      if (!found.ok) {
        return jsonResponse({ error: found.error, qr_status: found.qr_status }, found.status, guard.sessionHeaders);
      }
      const [txs, vouchers] = await Promise.all([
        repositories.transactions.listRecentByCustomer(found.customer.id, 10),
        repositories.vouchers.listByCustomer(found.customer.id, 100),
      ]);
      return jsonResponse({
        customer: serializeCustomer(found.customer, { scope: "staff" }),
        transactions: txs,
        vouchers,
      }, 200, guard.sessionHeaders);
    },

    async earn(request, isHttps) {
      const guard = await requireStaffAuth(request, container, isHttps);
      if (!guard.ok) return guard.response;
      const body = await parseJsonBody(request);
      const amount = parsePositiveAmount(body.amount_lyd);
      if (!amount) {
        return jsonResponse({ error: "يرجى إدخال قيمة فاتورة صحيحة أكبر من صفر." }, 400, guard.sessionHeaders);
      }
      const found = await identifyCustomer(sql, {
        qrToken: body.qr_token, query: body.query, phone: body.phone, exact: true,
      });
      if (!found.ok) {
        return jsonResponse({ error: found.error, qr_status: found.qr_status }, found.status, guard.sessionHeaders);
      }
      const note = String(body.note || "").trim() || (Number(body.multiplier) === 2 ? "نقاط مضاعفة" : "شراء");
      try {
        const result = await useCases.createSaleInvoice({
          customerId: found.customer.id,
          amountLyd: amount.raw,
          discountLyd: String(body.discount_lyd ?? "0"),
          voucherCode: body.voucher_code,
          multiplier: body.multiplier,
          paymentMethod: body.payment_method,
          note,
          operationId: body.operation_id,
        });
        return jsonResponse({
          customer: serializeCustomer(result.customer, { scope: "staff" }),
          earned_points: result.earnedPoints,
          duplicate: result.duplicate,
          invoice: result.invoice,
          voucher_applied_lyd: result.voucherAppliedLyd,
          voucher_remaining_lyd: result.voucherRemainingLyd,
          transaction: result.transaction,
        }, 200, guard.sessionHeaders);
      } catch (err) {
        if (!err.status) console.error(JSON.stringify({ event: "staff_earn_error", message: err.message }));
        return jsonResponse({ error: err.status ? err.message : "تعذر تسجيل العملية." }, err.status || 500, guard.sessionHeaders);
      }
    },

    async redeem(request, isHttps) {
      const guard = await requireStaffAuth(request, container, isHttps);
      if (!guard.ok) return guard.response;
      const body = await parseJsonBody(request);
      const pointsToRedeem = parsePositiveInteger(body.points);
      if (!pointsToRedeem) {
        return jsonResponse({ error: "يرجى إدخال عدد نقاط صحيح للاستبدال." }, 400, guard.sessionHeaders);
      }
      const found = await identifyCustomer(sql, {
        qrToken: body.qr_token, query: body.query, phone: body.phone, exact: true,
      });
      if (!found.ok) {
        return jsonResponse({ error: found.error, qr_status: found.qr_status }, found.status, guard.sessionHeaders);
      }
      try {
        const result = await useCases.redeemPoints({
          customerId: found.customer.id,
          pointsToRedeem,
          note: String(body.note || "").trim(),
          operationId: body.operation_id,
        });
        return jsonResponse({
          customer: serializeCustomer(result.customer, { scope: "staff" }),
          redeemed_points: result.redeemedPoints,
          voucher_count: result.voucherCount,
          voucher_value_lyd: result.voucherValueLyd,
          vouchers: result.vouchers,
          duplicate: result.duplicate,
          discount_lyd: result.discountLyd,
          transaction: result.transaction,
        }, 200, guard.sessionHeaders);
      } catch (err) {
        if (!err.status) console.error(JSON.stringify({ event: "staff_redeem_error", message: err.message }));
        return jsonResponse({ error: err.status ? err.message : "تعذر استبدال النقاط." }, err.status || 500, guard.sessionHeaders);
      }
    },

    async refund(request, isHttps) {
      const guard = await requireStaffAuth(request, container, isHttps);
      if (!guard.ok) return guard.response;
      const body = await parseJsonBody(request);
      const txId = parseOptionalTransactionId(body.transaction_id);
      if (!txId.ok) {
        return jsonResponse({ error: txId.error }, 400, guard.sessionHeaders);
      }
      const found = await identifyCustomer(sql, {
        qrToken: body.qr_token, query: body.query, phone: body.phone, exact: true,
      });
      if (!found.ok) {
        return jsonResponse({ error: found.error, qr_status: found.qr_status }, found.status, guard.sessionHeaders);
      }
      try {
        const result = await useCases.refundTransaction({
          customerId: found.customer.id,
          transactionId: txId.value,
          note: String(body.note || "").trim(),
        });
        const vouchers = await repositories.vouchers.listByCustomer(found.customer.id, 100);
        return jsonResponse({
          customer: serializeCustomer(result.customer, { scope: "staff" }),
          reversed_points: result.reversedPoints,
          reversed_tx_id: result.reversedTxId,
          restored_voucher_lyd: result.restoredVoucherLyd || 0,
          cancelled_voucher_lyd: result.cancelledVoucherLyd || 0,
          vouchers,
          transaction: result.transaction,
        }, 200, guard.sessionHeaders);
      } catch (err) {
        if (!err.status) console.error(JSON.stringify({ event: "staff_refund_error", message: err.message }));
        return jsonResponse({ error: err.status ? err.message : "تعذر عكس العملية." }, err.status || 500, guard.sessionHeaders);
      }
    },
  };
}
