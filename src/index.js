import { neon, Pool } from "@neondatabase/serverless";
import { renderCustomerPage, renderRegistrationPage, renderStaffPage } from "./ui.js";
import {
  buildClearSessionCookie,
  buildSessionCookie,
  checkRateLimit,
  clearFailedAttempts,
  createStaffSession,
  destroyAllStaffSessions,
  destroyStaffSession,
  getClientIp,
  getSecurityConfig,
  hashPin,
  isValidPinFormat,
  recordFailedAttempt,
  validateStaffRequest,
  verifyAdminSecret,
  verifyPinHash,
} from "./auth.js";
import {
  checkAndIncrementRegRateLimit,
  ensureCustomerQr,
  generateQrToken,
  identifyCustomer,
  isValidDob,
  isValidEmail,
  isValidPhone,
  normalizePhone,
  phoneCandidates,
  serializeCustomer,
} from "./qr.js";
import {
  applyEarnTransaction,
  applyRedeemTransaction,
  applyRefundReversal,
} from "./loyalty.js";
import { handleManager } from "./manager.js";

function createPoolTxRunner(databaseUrl) {
  return async (fn) => {
    const pool = new Pool({ connectionString: databaseUrl });
    try {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await fn((text, params) => client.query(text, params));
        await client.query("COMMIT");
        return result;
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    } finally {
      await pool.end();
    }
  };
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "SAMEORIGIN",
      ...extraHeaders,
    },
  });
}

function htmlResponse(html, status = 200) {
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "SAMEORIGIN",
    },
  });
}

async function requireStaffAuth(request, sql, env, isHttps) {
  const auth = await validateStaffRequest(request, sql, env);
  if (!auth.authorized) {
    return {
      ok: false,
      response: jsonResponse(
        {
          error:
            auth.reason === "expired_session"
              ? "انتهت الجلسة بسبب عدم النشاط. يرجى إدخال رمز PIN مجدداً."
              : "غير مصرح. يرجى إدخال رمز PIN للكاشير أولاً.",
          auth_required: true,
        },
        401,
        { "Set-Cookie": buildClearSessionCookie({ secure: isHttps }) }
      ),
    };
  }

  const sessionHeaders = auth.refreshedToken
    ? { "Set-Cookie": buildSessionCookie(auth.refreshedToken, auth.ttlSeconds, { secure: isHttps }) }
    : {};

  return { ok: true, sessionHeaders };
}

async function requireAdminAuth(request, body, sql, env) {
  const adminIpKey = `admin:${getClientIp(request)}`;
  const rate = await checkRateLimit(sql, adminIpKey);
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

  const adminCheck = await verifyAdminSecret(request, body, env);
  if (!adminCheck.ok) {
    if (adminCheck.status === 403) {
      const attempt = await recordFailedAttempt(sql, adminIpKey);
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

  await clearFailedAttempts(sql, adminIpKey);
  return { ok: true };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    const isHttps = url.protocol === "https:";

    if (!env.DATABASE_URL) {
      return jsonResponse({ error: "DATABASE_URL is not configured." }, 500);
    }

    const sql = neon(env.DATABASE_URL);
    const txRunner = createPoolTxRunner(env.DATABASE_URL);
    const brandName = env.BRAND_NAME || "نفائس الدار";
    const currency = env.CURRENCY || "د.ل";
    const pointsPerLyd = Number(env.POINTS_PER_LYD || "1");
    const lydPerPoint = Number(env.LYD_PER_POINT || "0.1");
    const otpRequired = String(env.SMS_OTP_REQUIRED || "").toLowerCase() === "true";

    try {

    if (pathname === "/manager" || pathname.startsWith("/api/manager/")) {
      return await handleManager(request, {
        sql, env, isHttps, requireAdminAuth, json: jsonResponse, html: htmlResponse,
      });
    }

    // HTML Pages
    if (request.method === "GET" && pathname === "/") {
      return htmlResponse(renderCustomerPage({ brandName, currency }));
    }

    if (request.method === "GET" && pathname === "/register") {
      return htmlResponse(renderRegistrationPage({ brandName, currency, otpRequired }));
    }

    if (request.method === "GET" && pathname === "/staff") {
      return htmlResponse(renderStaffPage({ brandName, currency }));
    }

    // API: Check Cashier PIN / Session Status
    if (request.method === "GET" && pathname === "/api/staff/session/status") {
      const auth = await validateStaffRequest(request, sql, env);
      const headers = {};
      if (auth.authorized && auth.refreshedToken) {
        headers["Set-Cookie"] = buildSessionCookie(auth.refreshedToken, auth.ttlSeconds, { secure: isHttps });
      } else if (!auth.authorized && auth.reason === "expired_session") {
        headers["Set-Cookie"] = buildClearSessionCookie({ secure: isHttps });
      }

      return jsonResponse(
        {
          authenticated: auth.authorized,
          pin_enabled: auth.pinEnabled,
          pin_configured: auth.pinConfigured,
          ttl_seconds: auth.ttlSeconds,
          reason: auth.reason,
        },
        200,
        headers
      );
    }

    // API: Verify Cashier PIN & Create Server Session
    if (request.method === "POST" && pathname === "/api/staff/pin/verify") {
      const ipKey = getClientIp(request);
      const rate = await checkRateLimit(sql, ipKey);
      if (!rate.allowed) {
        return jsonResponse(
          {
            error: `تم إيقاف المحاولات مؤقتاً لكثرة الإدخالات الخاطئة. يرجى الانتظار ${rate.retryAfterSeconds} ثانية.`,
            locked: true,
            retry_after_seconds: rate.retryAfterSeconds,
          },
          429
        );
      }

      const config = await getSecurityConfig(sql, env);
      if (!config.pinEnabled) {
        return jsonResponse({
          authenticated: true,
          pin_enabled: false,
          ttl_seconds: config.sessionTtlSeconds,
        });
      }

      if (!config.pinConfigured) {
        return jsonResponse(
          {
            error: "لم يتم تعيين رمز PIN للكاشير بعد. يرجى إنشاؤه من إعدادات المدير.",
            pin_configured: false,
          },
          403
        );
      }

      const body = await request.json().catch(() => ({}));
      const pin = String(body.pin || "").trim();
      if (!isValidPinFormat(pin)) {
        return jsonResponse({ error: "يرجى إدخال رمز PIN مكون من 4 إلى 8 أرقام." }, 400);
      }

      const valid = await verifyPinHash(pin, config.pinSalt, config.pinHash);
      if (!valid) {
        const attempt = await recordFailedAttempt(sql, ipKey);
        if (attempt.locked) {
          return jsonResponse(
            {
              error: `رمز PIN غير صحيح. تم قفل المحاولات لمدة ${Math.ceil(attempt.lockoutSeconds / 60)} دقائق.`,
              locked: true,
              retry_after_seconds: attempt.lockoutSeconds,
            },
            429
          );
        }
        return jsonResponse(
          {
            error: `رمز PIN غير صحيح. المحاولات المتبقية: ${attempt.remainingAttempts}`,
            remaining_attempts: attempt.remainingAttempts,
          },
          401
        );
      }

      await clearFailedAttempts(sql, ipKey);
      const session = await createStaffSession(sql, config.sessionTtlSeconds);

      return jsonResponse(
        {
          authenticated: true,
          pin_enabled: true,
          ttl_seconds: config.sessionTtlSeconds,
        },
        200,
        { "Set-Cookie": buildSessionCookie(session.token, config.sessionTtlSeconds, { secure: isHttps }) }
      );
    }

    // API: Lock / Logout Cashier Session
    if (request.method === "POST" && pathname === "/api/staff/lock") {
      await destroyStaffSession(sql, request);
      return jsonResponse({ locked: true }, 200, { "Set-Cookie": buildClearSessionCookie({ secure: isHttps }) });
    }

    // API: Admin PIN Management (Create, Change, Reset, Enable/Disable)
    if (request.method === "POST" && pathname === "/api/admin/pin") {
      const body = await request.json().catch(() => ({}));
      const adminAuth = await requireAdminAuth(request, body, sql, env);
      if (!adminAuth.ok) return adminAuth.response;

      const action = String(body.action || "set").trim();
      const currentConfig = await getSecurityConfig(sql, env);

      if (action === "toggle") {
        const enabled = Boolean(body.pin_enabled);
        if (enabled && !currentConfig.pinConfigured) {
          return jsonResponse({ error: "لا يمكن تفعيل الحماية قبل تعيين رمز PIN أولاً." }, 400);
        }
        await sql`
          UPDATE staff_security_config
          SET pin_enabled = ${enabled}, updated_at = NOW()
          WHERE id = 1
        `;
        if (!enabled) {
          await destroyAllStaffSessions(sql);
        }
        return jsonResponse({
          message: enabled ? "تم تفعيل حماية رمز PIN للكاشير." : "تم إيقاف حماية رمز PIN للكاشير.",
          pin_enabled: enabled,
          pin_configured: currentConfig.pinConfigured,
        });
      }

      if (action === "reset") {
        await sql`
          UPDATE staff_security_config
          SET pin_hash = NULL, pin_salt = NULL, updated_at = NOW()
          WHERE id = 1
        `;
        await destroyAllStaffSessions(sql);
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

      const { saltHex, hashHex } = await hashPin(newPin);
      await sql`
        UPDATE staff_security_config
        SET pin_hash = ${hashHex},
            pin_salt = ${saltHex},
            pin_enabled = TRUE,
            session_ttl_seconds = ${ttlSeconds},
            updated_at = NOW()
        WHERE id = 1
      `;
      await destroyAllStaffSessions(sql);

      return jsonResponse(
        {
          message: "تم حفظ رمز PIN الجديد وتفعيل الحماية بنجاح.",
          pin_enabled: true,
          pin_configured: true,
          ttl_seconds: ttlSeconds,
        },
        200,
        { "Set-Cookie": buildClearSessionCookie({ secure: isHttps }) }
      );
    }

    // API: Admin Customer QR Management (Inspect, Regenerate, Revoke, Reactivate)
    if (request.method === "POST" && pathname === "/api/admin/qr") {
      const body = await request.json().catch(() => ({}));
      const adminAuth = await requireAdminAuth(request, body, sql, env);
      if (!adminAuth.ok) return adminAuth.response;

      const action = String(body.action || "inspect").trim();
      const lookup = await identifyCustomer(sql, {
        qrToken: body.qr_token,
        query: body.query,
        phone: body.phone,
      });
      if (!lookup.ok) {
        return jsonResponse({ error: lookup.error }, lookup.status);
      }

      let customer = lookup.customer;
      if (!customer.qr_token) {
        await ensureCustomerQr(sql, customer.id, "ADMIN");
        const refreshed = await sql`SELECT * FROM customers WHERE id = ${customer.id}`;
        customer = refreshed[0];
      }

      if (action === "regenerate") {
        const nextToken = generateQrToken();
        const updated = await sql`
          UPDATE customers
          SET qr_token = ${nextToken},
              qr_status = 'ACTIVE',
              qr_created_at = NOW(),
              qr_revoked_at = NULL
          WHERE id = ${customer.id}
          RETURNING *
        `;
        await sql`
          INSERT INTO customer_qr_history (customer_id, qr_token, action, actor_role)
          VALUES (${customer.id}, ${nextToken}, 'REGENERATED', 'ADMIN')
        `;
        return jsonResponse({
          message: "تم إنشاء رمز QR جديد وإبطال الرمز السابق نهائياً.",
          customer: serializeCustomer(updated[0], { scope: "admin" }),
        });
      }

      if (action === "revoke") {
        const updated = await sql`
          UPDATE customers
          SET qr_status = 'REVOKED',
              qr_revoked_at = NOW()
          WHERE id = ${customer.id}
          RETURNING *
        `;
        await sql`
          INSERT INTO customer_qr_history (customer_id, qr_token, action, actor_role)
          VALUES (${customer.id}, ${customer.qr_token}, 'REVOKED', 'ADMIN')
        `;
        return jsonResponse({
          message: "تم إلغاء رمز QR للعميل.",
          customer: serializeCustomer(updated[0], { scope: "admin" }),
        });
      }

      if (action === "reactivate") {
        const updated = await sql`
          UPDATE customers
          SET qr_status = 'ACTIVE',
              qr_revoked_at = NULL
          WHERE id = ${customer.id}
          RETURNING *
        `;
        await sql`
          INSERT INTO customer_qr_history (customer_id, qr_token, action, actor_role)
          VALUES (${customer.id}, ${customer.qr_token}, 'REACTIVATED', 'ADMIN')
        `;
        return jsonResponse({
          message: "تم إعادة تفعيل رمز QR للعميل.",
          customer: serializeCustomer(updated[0], { scope: "admin" }),
        });
      }

      return jsonResponse({
        message: "تم جلب حالة رمز QR بنجاح.",
        customer: serializeCustomer(customer, { scope: "admin" }),
      });
    }

    // API: Optional SMS OTP Send for Self-Service Registration
    if (request.method === "POST" && pathname === "/api/register/otp/send") {
      const ipKey = getClientIp(request);
      const rate = await checkAndIncrementRegRateLimit(sql, ipKey);
      if (!rate.allowed) {
        return jsonResponse(
          { error: `يرجى المحاولة بعد ${rate.retryAfterSeconds} ثانية.` },
          429
        );
      }

      const body = await request.json().catch(() => ({}));
      const phone = normalizePhone(body.phone);
      if (!isValidPhone(phone)) {
        return jsonResponse({ error: "يرجى إدخال رقم هاتف صحيح." }, 400);
      }

      const code = String(Math.floor(100000 + Math.random() * 900000));
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

      await sql`
        INSERT INTO phone_otp_challenges (phone, otp_code, expires_at, verified, attempts)
        VALUES (${phone}, ${code}, ${expiresAt}, FALSE, 0)
        ON CONFLICT (phone) DO UPDATE SET
          otp_code = ${code},
          expires_at = ${expiresAt},
          verified = FALSE,
          attempts = 0
      `;

      if (env.SMS_OTP_WEBHOOK_URL) {
        await fetch(env.SMS_OTP_WEBHOOK_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(env.SMS_OTP_WEBHOOK_TOKEN ? { Authorization: `Bearer ${env.SMS_OTP_WEBHOOK_TOKEN}` } : {}),
          },
          body: JSON.stringify({
            phone,
            message: `${brandName}: رمز التحقق الخاص بك هو ${code}`,
          }),
        }).catch(() => {});
        return jsonResponse({ sent: true, message: "تم إرسال رمز التحقق إلى هاتفك." });
      }

      return jsonResponse({
        sent: false,
        message: "خدمة الرسائل النصية غير مفعلة حالياً؛ يمكنك المتابعة مباشرة.",
      });
    }

    // API: Register new customer (Public self-service)
    if (request.method === "POST" && pathname === "/api/register") {
      const ipKey = getClientIp(request);
      const rate = await checkAndIncrementRegRateLimit(sql, ipKey);
      if (!rate.allowed) {
        return jsonResponse(
          { error: `تم تجاوز الحد المسموح. يرجى المحاولة بعد ${rate.retryAfterSeconds} ثانية.` },
          429
        );
      }

      const body = await request.json().catch(() => ({}));
      const fullName = String(body.full_name || "").trim();
      const phone = normalizePhone(body.phone);
      const email = String(body.email || "").trim().toLowerCase() || null;
      const dobRaw = String(body.date_of_birth || "").trim() || null;
      const acceptedTerms = body.accept_terms === undefined ? true : Boolean(body.accept_terms);
      const otpCode = String(body.otp_code || "").trim();

      if (!fullName || fullName.length < 2 || !isValidPhone(phone)) {
        return jsonResponse({ error: "الاسم الكامل ورقم الهاتف الصحيح مطلوبان." }, 400);
      }
      if (!isValidEmail(email)) {
        return jsonResponse({ error: "صيغة البريد الإلكتروني غير صحيحة." }, 400);
      }
      if (!isValidDob(dobRaw)) {
        return jsonResponse({ error: "تاريخ الميلاد غير صحيح." }, 400);
      }
      if (!acceptedTerms) {
        return jsonResponse({ error: "يرجى الموافقة على سياسة الخصوصية وشروط برنامج الولاء." }, 400);
      }

      if (otpRequired && env.SMS_OTP_WEBHOOK_URL) {
        const otpRows = await sql`
          SELECT otp_code, expires_at
          FROM phone_otp_challenges
          WHERE phone = ${phone}
        `;
        if (otpRows.length === 0 || new Date(otpRows[0].expires_at).getTime() < Date.now()) {
          return jsonResponse({ error: "يرجى طلب رمز تحقق جديد (OTP)." }, 400);
        }
        if (otpRows[0].otp_code !== otpCode) {
          await sql`
            UPDATE phone_otp_challenges
            SET attempts = attempts + 1
            WHERE phone = ${phone}
          `;
          return jsonResponse({ error: "رمز التحقق (OTP) غير صحيح." }, 400);
        }
        await sql`DELETE FROM phone_otp_challenges WHERE phone = ${phone}`;
      }

      const candidates = phoneCandidates(phone);
      const existing = await sql`SELECT * FROM customers WHERE phone = ANY(${candidates})`;
      if (existing.length > 0) {
        const ensured = await ensureCustomerQr(sql, existing[0].id, "SELF_SERVICE");
        return jsonResponse(
          {
            duplicate: true,
            message: "هذا الرقم مسجل مسبقاً. تم استرجاع بطاقتك ورمز QR الخاص بك.",
            customer: serializeCustomer({ ...existing[0], ...ensured }, { scope: "customer" }),
          },
          200
        );
      }

      const qrToken = generateQrToken();
      const inserted = await sql`
        INSERT INTO customers (
          full_name, phone, email, date_of_birth, terms_accepted_at,
          points, total_spent_lyd, tier, qr_token, qr_status, qr_created_at
        )
        VALUES (
          ${fullName}, ${phone}, ${email}, ${dobRaw}, NOW(),
          0, 0, 'برونزي', ${qrToken}, 'ACTIVE', NOW()
        )
        RETURNING *
      `;

      await sql`
        INSERT INTO customer_qr_history (customer_id, qr_token, action, actor_role)
        VALUES (${inserted[0].id}, ${qrToken}, 'CREATED', 'SELF_SERVICE')
      `;

      return jsonResponse(
        { customer: serializeCustomer(inserted[0], { scope: "customer" }) },
        201
      );
    }

    // API: Phone-number-only login / QR recovery (no OTP)
    if (request.method === "POST" && pathname === "/api/login") {
      const body = await request.json().catch(() => ({}));
      const phone = normalizePhone(body.phone);
      const candidates = phoneCandidates(body.phone);
      if (!phone || candidates.length === 0) {
        return jsonResponse({ error: "يرجى إدخال رقم الهاتف." }, 400);
      }

      const rows = await sql`SELECT * FROM customers WHERE phone = ANY(${candidates})`;
      if (rows.length === 0) {
        return jsonResponse({ error: "لم يتم العثور على عميل بهذا الرقم." }, 404);
      }

      const ensured = await ensureCustomerQr(sql, rows[0].id, "CUSTOMER_LOOKUP");
      const customerRow = { ...rows[0], ...ensured };
      const txs = await sql`
        SELECT id, tx_type, amount_lyd, points_delta, note, created_at
        FROM transactions
        WHERE customer_id = ${customerRow.id}
        ORDER BY id DESC
        LIMIT 20
      `;

      return jsonResponse({
        customer: serializeCustomer(customerRow, { scope: "customer" }),
        transactions: txs,
      });
    }

    // API: Unified Cashier Customer Identification (QR Token or Manual Query)
    if (request.method === "POST" && pathname === "/api/staff/identify") {
      const guard = await requireStaffAuth(request, sql, env, isHttps);
      if (!guard.ok) return guard.response;

      const body = await request.json().catch(() => ({}));
      const found = await identifyCustomer(sql, {
        qrToken: body.qr_token,
        query: body.query,
        phone: body.phone,
      });
      if (!found.ok) {
        return jsonResponse(
          { error: found.error, qr_status: found.qr_status },
          found.status,
          guard.sessionHeaders
        );
      }

      const txs = await sql`
        SELECT id, tx_type, amount_lyd, points_delta, note, reference_tx_id, created_at
        FROM transactions
        WHERE customer_id = ${found.customer.id}
        ORDER BY id DESC
        LIMIT 10
      `;

      return jsonResponse(
        {
          customer: serializeCustomer(found.customer, { scope: "staff" }),
          transactions: txs,
        },
        200,
        guard.sessionHeaders
      );
    }

    // API: Staff Earn Points
    if (request.method === "POST" && pathname === "/api/staff/earn") {
      const guard = await requireStaffAuth(request, sql, env, isHttps);
      if (!guard.ok) return guard.response;

      const body = await request.json().catch(() => ({}));
      const rawAmount = String(body.amount_lyd ?? "").trim();
      const amountLyd = Number(rawAmount);
      if (!rawAmount || !Number.isFinite(amountLyd) || amountLyd <= 0 || amountLyd > 1000000) {
        return jsonResponse(
          { error: "يرجى إدخال قيمة فاتورة صحيحة أكبر من صفر." },
          400,
          guard.sessionHeaders
        );
      }

      const found = await identifyCustomer(sql, {
        qrToken: body.qr_token,
        query: body.query,
        phone: body.phone,
      });
      if (!found.ok) {
        return jsonResponse(
          { error: found.error, qr_status: found.qr_status },
          found.status,
          guard.sessionHeaders
        );
      }

      const note =
        String(body.note || "").trim() || (Number(body.multiplier) === 2 ? "نقاط مضاعفة" : "شراء");

      try {
        const result = await applyEarnTransaction(txRunner, {
          customerId: found.customer.id,
          amountLyd,
          pointsPerLyd,
          multiplier: body.multiplier,
          note,
        });
        return jsonResponse(
          {
            customer: serializeCustomer(result.customer, { scope: "staff" }),
            earned_points: result.earnedPoints,
            transaction: result.transaction,
          },
          200,
          guard.sessionHeaders
        );
      } catch (err) {
        if (!err.status) {
          console.error(JSON.stringify({ event: "staff_earn_error", message: err.message }));
        }
        return jsonResponse(
          { error: err.status ? err.message : "تعذر تسجيل العملية." },
          err.status || 500,
          guard.sessionHeaders
        );
      }
    }

    // API: Staff Redeem Points
    if (request.method === "POST" && pathname === "/api/staff/redeem") {
      const guard = await requireStaffAuth(request, sql, env, isHttps);
      if (!guard.ok) return guard.response;

      const body = await request.json().catch(() => ({}));
      const rawPts = String(body.points ?? "").trim();
      const pointsToRedeem = /^\d+$/.test(rawPts) ? Number(rawPts) : NaN;
      if (!Number.isSafeInteger(pointsToRedeem) || pointsToRedeem <= 0) {
        return jsonResponse(
          { error: "يرجى إدخال عدد نقاط صحيح للاستبدال." },
          400,
          guard.sessionHeaders
        );
      }

      const found = await identifyCustomer(sql, {
        qrToken: body.qr_token,
        query: body.query,
        phone: body.phone,
      });
      if (!found.ok) {
        return jsonResponse(
          { error: found.error, qr_status: found.qr_status },
          found.status,
          guard.sessionHeaders
        );
      }

      const note = String(body.note || "").trim() || "استبدال نقاط";

      try {
        const result = await applyRedeemTransaction(txRunner, {
          customerId: found.customer.id,
          pointsToRedeem,
          lydPerPoint,
          note,
        });
        return jsonResponse(
          {
            customer: serializeCustomer(result.customer, { scope: "staff" }),
            redeemed_points: result.redeemedPoints,
            discount_lyd: result.discountLyd,
            transaction: result.transaction,
          },
          200,
          guard.sessionHeaders
        );
      } catch (err) {
        if (!err.status) {
          console.error(JSON.stringify({ event: "staff_redeem_error", message: err.message }));
        }
        return jsonResponse(
          { error: err.status ? err.message : "تعذر استبدال النقاط." },
          err.status || 500,
          guard.sessionHeaders
        );
      }
    }

    // API: Staff Refund / Reversal
    if (request.method === "POST" && pathname === "/api/staff/refund") {
      const guard = await requireStaffAuth(request, sql, env, isHttps);
      if (!guard.ok) return guard.response;

      const body = await request.json().catch(() => ({}));
      const rawTxId = body.transaction_id === undefined || body.transaction_id === null
        ? ""
        : String(body.transaction_id).trim();
      let transactionId;
      if (rawTxId !== "") {
        const parsedTxId = /^\d+$/.test(rawTxId) ? Number(rawTxId) : NaN;
        if (!Number.isSafeInteger(parsedTxId) || parsedTxId <= 0) {
          return jsonResponse(
            { error: "رقم العملية غير صالح." },
            400,
            guard.sessionHeaders
          );
        }
        transactionId = parsedTxId;
      }

      const found = await identifyCustomer(sql, {
        qrToken: body.qr_token,
        query: body.query,
        phone: body.phone,
      });
      if (!found.ok) {
        return jsonResponse(
          { error: found.error, qr_status: found.qr_status },
          found.status,
          guard.sessionHeaders
        );
      }

      try {
        const result = await applyRefundReversal(txRunner, {
          customerId: found.customer.id,
          transactionId,
          note: String(body.note || "").trim(),
        });
        return jsonResponse(
          {
            customer: serializeCustomer(result.customer, { scope: "staff" }),
            reversed_points: result.reversedPoints,
            reversed_tx_id: result.reversedTxId,
            transaction: result.transaction,
          },
          200,
          guard.sessionHeaders
        );
      } catch (err) {
        if (!err.status) {
          console.error(JSON.stringify({ event: "staff_refund_error", message: err.message }));
        }
        return jsonResponse(
          { error: err.status ? err.message : "تعذر عكس العملية." },
          err.status || 500,
          guard.sessionHeaders
        );
      }
    }

    return jsonResponse({ error: "Not found" }, 404);
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "unhandled_error",
          method: request.method,
          path: pathname,
          message: err?.message || String(err),
        })
      );
      return jsonResponse({ error: "حدث خطأ غير متوقع في الخادم." }, 500);
    }
  },
};