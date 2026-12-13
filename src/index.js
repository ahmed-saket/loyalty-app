import { neon } from "@neondatabase/serverless";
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
  formatMembershipNumber,
  generateQrToken,
  isValidDob,
  isValidEmail,
} from "./qr.js";

function normalizePhone(raw = "") {
  return String(raw).replace(/[^\d+]/g, "").trim();
}

function isValidPhone(phone) {
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15;
}

function computeTier(points) {
  if (points >= 1000) return { tier: "ذهبي", nextTier: null, min: 1000, max: 1000 };
  if (points >= 300) return { tier: "فضي", nextTier: "ذهبي", min: 300, max: 1000 };
  return { tier: "برونزي", nextTier: "فضي", min: 0, max: 300 };
}

function serializeCustomer(row, { includePhone = true } = {}) {
  const tierInfo = computeTier(row.points);
  const out = {
    membership_number: formatMembershipNumber(row.id),
    full_name: row.full_name,
    points: row.points,
    total_spent_lyd: row.total_spent_lyd,
    tier: row.tier || tierInfo.tier,
    created_at: row.created_at,
    qr_token: row.qr_token,
    qr_status: row.qr_status || "ACTIVE",
    qr_created_at: row.qr_created_at,
    qr_revoked_at: row.qr_revoked_at,
    ...tierInfo,
  };
  if (includePhone) {
    out.phone = row.phone;
    out.email = row.email || null;
    out.date_of_birth = row.date_of_birth || null;
  }
  return out;
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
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
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (!env.DATABASE_URL) {
      return jsonResponse({ error: "DATABASE_URL is not configured." }, 500);
    }

    const sql = neon(env.DATABASE_URL);
    const brandName = env.BRAND_NAME || "نفائس الدار";
    const currency = env.CURRENCY || "د.ل";
    const pointsPerLyd = Number(env.POINTS_PER_LYD || "1");
    const lydPerPoint = Number(env.LYD_PER_POINT || "0.1");
    const otpRequired = String(env.SMS_OTP_REQUIRED || "").toLowerCase() === "true";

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
        headers["Set-Cookie"] = buildSessionCookie(auth.refreshedToken, auth.ttlSeconds);
      } else if (!auth.authorized && auth.reason === "expired_session") {
        headers["Set-Cookie"] = buildClearSessionCookie();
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
        return jsonResponse({ authenticated: true, pin_enabled: false, ttl_seconds: config.sessionTtlSeconds });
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
        {
          "Set-Cookie": buildSessionCookie(session.token, config.sessionTtlSeconds),
        }
      );
    }

    // API: Lock / Logout Cashier Session
    if (request.method === "POST" && pathname === "/api/staff/lock") {
      await destroyStaffSession(sql, request);
      return jsonResponse({ locked: true }, 200, { "Set-Cookie": buildClearSessionCookie() });
    }

    // API: Admin PIN Management
    if (request.method === "POST" && pathname === "/api/admin/pin") {
      const body = await request.json().catch(() => ({}));
      const adminCheck = verifyAdminSecret(request, body, env);
      if (!adminCheck.ok) {
        return jsonResponse({ error: adminCheck.error }, adminCheck.status);
      }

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

      const ttlSeconds = body.session_ttl_seconds
        ? Math.max(60, Math.min(86400, parseInt(body.session_ttl_seconds, 10)))
        : currentConfig.sessionTtlSeconds;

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
        { "Set-Cookie": buildClearSessionCookie() }
      );
    }

    // API: Admin Customer QR Management (Inspect, Regenerate, Revoke, Reactivate)
    if (request.method === "POST" && pathname === "/api/admin/qr") {
      const body = await request.json().catch(() => ({}));
      const adminCheck = verifyAdminSecret(request, body, env);
      if (!adminCheck.ok) {
        return jsonResponse({ error: adminCheck.error }, adminCheck.status);
      }

      const phone = normalizePhone(body.phone || "");
      const tokenQuery = String(body.qr_token || "").trim();
      const action = String(body.action || "inspect").trim();

      if (!phone && !tokenQuery) {
        return jsonResponse({ error: "يرجى إدخال رقم هاتف العميل أو رمز QR." }, 400);
      }

      const rows = phone
        ? await sql`SELECT * FROM customers WHERE phone = ${phone}`
        : await sql`SELECT * FROM customers WHERE qr_token = ${tokenQuery}`;

      if (rows.length === 0) {
        return jsonResponse({ error: "لم يتم العثور على العميل." }, 404);
      }

      let customer = rows[0];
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
          customer: serializeCustomer(updated[0]),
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
          message: "تم إيقاف (إلغاء) رمز QR للعميل.",
          customer: serializeCustomer(updated[0]),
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
          customer: serializeCustomer(updated[0]),
        });
      }

      return jsonResponse({
        message: "تم جلب بيانات رمز QR بنجاح.",
        customer: serializeCustomer(customer),
      });
    }

    // API: Optional SMS OTP Send for Self-Service Registration
    if (request.method === "POST" && pathname === "/api/register/otp/send") {
      const ipKey = getClientIp(request);
      const rate = await checkAndIncrementRegRateLimit(sql, ipKey);
      if (!rate.allowed) {
        return jsonResponse(
          { error: `تم تجاوز الحد المسموح للطلبات. يرجى المحاولة بعد ${rate.retryAfterSeconds} ثانية.` },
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

    // API: Register new customer (Public self-service, no OTP required unless SMS_OTP_REQUIRED=true)
    if (request.method === "POST" && pathname === "/api/register") {
      const ipKey = getClientIp(request);
      const rate = await checkAndIncrementRegRateLimit(sql, ipKey);
      if (!rate.allowed) {
        return jsonResponse(
          { error: `تم تجاوز الحد المسموح للتسجيل. يرجى المحاولة بعد ${rate.retryAfterSeconds} ثانية.` },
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

      if (!fullName || fullName.length < 2) {
        return jsonResponse({ error: "الاسم الكامل ورقم الهاتف مطلوبان." }, 400);
      }
      if (!isValidPhone(phone)) {
        return jsonResponse({ error: "يرجى إدخال رقم هاتف صحيح." }, 400);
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
          SELECT otp_code, expires_at, attempts
          FROM phone_otp_challenges
          WHERE phone = ${phone}
        `;
        if (otpRows.length === 0 || new Date(otpRows[0].expires_at).getTime() < Date.now()) {
          return jsonResponse({ error: "يرجى طلب رمز تحقق جديد (OTP) لهاتفك." }, 400);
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

      const existing = await sql`SELECT * FROM customers WHERE phone = ${phone}`;
      if (existing.length > 0) {
        const ensured = await ensureCustomerQr(sql, existing[0].id, "SELF_SERVICE");
        const merged = { ...existing[0], ...ensured };
        return jsonResponse(
          {
            duplicate: true,
            message: "هذا الرقم مسجل مسبقاً. تم عرض بطاقتك ورمز QR الخاص بك.",
            customer: serializeCustomer(merged),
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
        {
          customer: serializeCustomer(inserted[0]),
        },
        201
      );
    }

    // API: Phone-number-only login / QR lookup (no OTP)
    if (request.method === "POST" && pathname === "/api/login") {
      const body = await request.json().catch(() => ({}));
      const phone = normalizePhone(body.phone);

      if (!phone) {
        return jsonResponse({ error: "يرجى إدخال رقم الهاتف." }, 400);
      }

      const rows = await sql`SELECT * FROM customers WHERE phone = ${phone}`;
      if (rows.length === 0) {
        return jsonResponse({ error: "لم يتم العثور على عميل بهذا الرقم." }, 404);
      }

      const ensured = await ensureCustomerQr(sql, rows[0].id, "CUSTOMER_LOOKUP");
      const customerRow = { ...rows[0], ...ensured };

      const txs = await sql`
        SELECT id, tx_type, amount_lyd, points_delta, note, created_at
        FROM transactions WHERE customer_id = ${customerRow.id}
        ORDER BY created_at DESC LIMIT 20
      `;

      return jsonResponse({
        customer: serializeCustomer(customerRow),
        transactions: txs,
      });
    }

    // API: Staff QR Lookup (Protected by Cashier PIN Session)
    if (request.method === "POST" && pathname === "/api/staff/qr/lookup") {
      const auth = await validateStaffRequest(request, sql, env);
      if (!auth.authorized) {
        return jsonResponse(
          { error: "غير مصرح. يرجى إدخال رمز PIN للكاشير أولاً.", auth_required: true },
          401,
          { "Set-Cookie": buildClearSessionCookie() }
        );
      }

      const body = await request.json().catch(() => ({}));
      const qrToken = String(body.qr_token || "").trim();
      const phone = normalizePhone(body.phone || "");

      if (!qrToken && !phone) {
        return jsonResponse({ error: "يرجى مسح رمز QR أو إدخال رقم الهاتف." }, 400);
      }

      const rows = qrToken
        ? await sql`SELECT * FROM customers WHERE qr_token = ${qrToken}`
        : await sql`SELECT * FROM customers WHERE phone = ${phone}`;

      if (rows.length === 0) {
        return jsonResponse({ error: "رمز QR أو بيانات العميل غير معروفة أو غير صحيحة." }, 404);
      }

      const customer = rows[0];
      if (customer.qr_status === "REVOKED") {
        return jsonResponse(
          {
            error: "رمز QR هذا ملغى (REVOKED). يرجى مراجعة الإدارة لإعادة إصداره.",
            qr_status: "REVOKED",
            customer: serializeCustomer(customer),
          },
          403
        );
      }

      const headers = auth.refreshedToken
        ? { "Set-Cookie": buildSessionCookie(auth.refreshedToken, auth.ttlSeconds) }
        : {};

      return jsonResponse({ customer: serializeCustomer(customer) }, 200, headers);
    }

    // API: Staff earn points (Protected by Cashier PIN Session)
    if (request.method === "POST" && pathname === "/api/staff/earn") {
      const auth = await validateStaffRequest(request, sql, env);
      if (!auth.authorized) {
        return jsonResponse(
          {
            error:
              auth.reason === "expired_session"
                ? "انتهت الجلسة بسبب عدم النشاط. يرجى إدخال رمز PIN مجدداً."
                : "غير مصرح. يرجى إدخال رمز PIN للكاشير أولاً.",
            auth_required: true,
          },
          401,
          { "Set-Cookie": buildClearSessionCookie() }
        );
      }

      const body = await request.json().catch(() => ({}));
      const qrToken = String(body.qr_token || "").trim();
      const phone = normalizePhone(body.phone || "");
      const amountLyd = Number(body.amount_lyd || 0);
      const multiplier = Number(body.multiplier || 1) === 2 ? 2 : 1;
      const note = String(body.note || "").trim() || (multiplier === 2 ? "نقاط مضاعفة" : "شراء");

      if ((!phone && !qrToken) || amountLyd <= 0) {
        return jsonResponse({ error: "رقم الهاتف أو رمز QR وقيمة الفاتورة مطلوبة." }, 400);
      }

      const earnedPoints = Math.max(1, Math.round(amountLyd * pointsPerLyd * multiplier));
      const rows = qrToken
        ? await sql`SELECT * FROM customers WHERE qr_token = ${qrToken}`
        : await sql`SELECT * FROM customers WHERE phone = ${phone}`;

      if (rows.length === 0) {
        return jsonResponse({ error: "العميل غير موجود." }, 404);
      }

      const customer = rows[0];
      if (qrToken && customer.qr_status === "REVOKED") {
        return jsonResponse({ error: "رمز QR ملغى ولا يمكن استخدامه." }, 403);
      }

      const newPoints = customer.points + earnedPoints;
      const newSpent = Number(customer.total_spent_lyd) + amountLyd;
      const tierInfo = computeTier(newPoints);

      const updated = await sql`
        UPDATE customers
        SET points = ${newPoints},
            total_spent_lyd = ${newSpent},
            tier = ${tierInfo.tier}
        WHERE id = ${customer.id}
        RETURNING *
      `;

      await sql`
        INSERT INTO transactions (customer_id, tx_type, amount_lyd, points_delta, note)
        VALUES (${customer.id}, 'EARN', ${amountLyd}, ${earnedPoints}, ${note})
      `;

      const headers = auth.refreshedToken
        ? { "Set-Cookie": buildSessionCookie(auth.refreshedToken, auth.ttlSeconds) }
        : {};

      return jsonResponse(
        {
          customer: serializeCustomer(updated[0]),
          earned_points: earnedPoints,
        },
        200,
        headers
      );
    }

    // API: Staff redeem points (Protected by Cashier PIN Session)
    if (request.method === "POST" && pathname === "/api/staff/redeem") {
      const auth = await validateStaffRequest(request, sql, env);
      if (!auth.authorized) {
        return jsonResponse(
          {
            error:
              auth.reason === "expired_session"
                ? "انتهت الجلسة بسبب عدم النشاط. يرجى إدخال رمز PIN مجدداً."
                : "غير مصرح. يرجى إدخال رمز PIN للكاشير أولاً.",
            auth_required: true,
          },
          401,
          { "Set-Cookie": buildClearSessionCookie() }
        );
      }

      const body = await request.json().catch(() => ({}));
      const qrToken = String(body.qr_token || "").trim();
      const phone = normalizePhone(body.phone || "");
      const pointsToRedeem = parseInt(body.points, 10);
      const note = String(body.note || "").trim() || "استبدال نقاط";

      if ((!phone && !qrToken) || !pointsToRedeem || pointsToRedeem <= 0) {
        return jsonResponse({ error: "رقم الهاتف أو رمز QR وعدد النقاط مطلوبان." }, 400);
      }

      const rows = qrToken
        ? await sql`SELECT * FROM customers WHERE qr_token = ${qrToken}`
        : await sql`SELECT * FROM customers WHERE phone = ${phone}`;

      if (rows.length === 0) {
        return jsonResponse({ error: "العميل غير موجود." }, 404);
      }

      const customer = rows[0];
      if (qrToken && customer.qr_status === "REVOKED") {
        return jsonResponse({ error: "رمز QR ملغى ولا يمكن استخدامه." }, 403);
      }

      if (customer.points < pointsToRedeem) {
        return jsonResponse({ error: "رصيد النقاط غير كافٍ." }, 400);
      }

      const discountLyd = Number((pointsToRedeem * lydPerPoint).toFixed(2));
      const newPoints = customer.points - pointsToRedeem;
      const tierInfo = computeTier(newPoints);

      const updated = await sql`
        UPDATE customers
        SET points = ${newPoints},
            tier = ${tierInfo.tier}
        WHERE id = ${customer.id}
        RETURNING *
      `;

      await sql`
        INSERT INTO transactions (customer_id, tx_type, amount_lyd, points_delta, note)
        VALUES (${customer.id}, 'REDEEM', ${discountLyd}, ${-pointsToRedeem}, ${note})
      `;

      const headers = auth.refreshedToken
        ? { "Set-Cookie": buildSessionCookie(auth.refreshedToken, auth.ttlSeconds) }
        : {};

      return jsonResponse(
        {
          customer: serializeCustomer(updated[0]),
          redeemed_points: pointsToRedeem,
          discount_lyd: discountLyd,
        },
        200,
        headers
      );
    }

    return jsonResponse({ error: "Not found" }, 404);
  },
};