import { neon } from "@neondatabase/serverless";
import { renderCustomerPage, renderStaffPage } from "./ui.js";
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

function normalizePhone(raw = "") {
  return String(raw).replace(/[^\d+]/g, "").trim();
}

function computeTier(points) {
  if (points >= 1000) return { tier: "ذهبي", nextTier: null, min: 1000, max: 1000 };
  if (points >= 300) return { tier: "فضي", nextTier: "ذهبي", min: 300, max: 1000 };
  return { tier: "برونزي", nextTier: "فضي", min: 0, max: 300 };
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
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

    // HTML Pages
    if (request.method === "GET" && pathname === "/") {
      return htmlResponse(renderCustomerPage({ brandName, currency }));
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
      return jsonResponse(
        { locked: true },
        200,
        { "Set-Cookie": buildClearSessionCookie() }
      );
    }

    // API: Admin PIN Management (Create, Change, Reset, Enable/Disable)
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
          return jsonResponse(
            { error: "لا يمكن تفعيل الحماية قبل تعيين رمز PIN أولاً." },
            400
          );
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

      // Default action: "set" (create or change PIN)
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

    // API: Register new customer (no OTP)
    if (request.method === "POST" && pathname === "/api/register") {
      const body = await request.json().catch(() => ({}));
      const fullName = String(body.full_name || "").trim();
      const phone = normalizePhone(body.phone);

      if (!fullName || !phone) {
        return jsonResponse({ error: "الاسم ورقم الهاتف مطلوبان." }, 400);
      }

      const existing = await sql`
        SELECT id, full_name, phone, points, total_spent_lyd, tier, created_at
        FROM customers WHERE phone = ${phone}
      `;
      if (existing.length > 0) {
        const tierInfo = computeTier(existing[0].points);
        return jsonResponse({ customer: { ...existing[0], ...tierInfo } }, 200);
      }

      const inserted = await sql`
        INSERT INTO customers (full_name, phone, points, total_spent_lyd, tier)
        VALUES (${fullName}, ${phone}, 0, 0, 'برونزي')
        RETURNING id, full_name, phone, points, total_spent_lyd, tier, created_at
      `;
      const tierInfo = computeTier(0);
      return jsonResponse({ customer: { ...inserted[0], ...tierInfo } }, 201);
    }

    // API: Phone-number-only login / lookup (no OTP)
    if (request.method === "POST" && pathname === "/api/login") {
      const body = await request.json().catch(() => ({}));
      const phone = normalizePhone(body.phone);

      if (!phone) {
        return jsonResponse({ error: "يرجى إدخال رقم الهاتف." }, 400);
      }

      const rows = await sql`
        SELECT id, full_name, phone, points, total_spent_lyd, tier, created_at
        FROM customers WHERE phone = ${phone}
      `;
      if (rows.length === 0) {
        return jsonResponse({ error: "لم يتم العثور على عميل بهذا الرقم." }, 404);
      }

      const txs = await sql`
        SELECT id, tx_type, amount_lyd, points_delta, note, created_at
        FROM transactions WHERE customer_id = ${rows[0].id}
        ORDER BY created_at DESC LIMIT 20
      `;
      const tierInfo = computeTier(rows[0].points);
      return jsonResponse({
        customer: { ...rows[0], ...tierInfo },
        transactions: txs,
      });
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
      const phone = normalizePhone(body.phone);
      const amountLyd = Number(body.amount_lyd || 0);
      const multiplier = Number(body.multiplier || 1) === 2 ? 2 : 1;
      const note = String(body.note || "").trim() || (multiplier === 2 ? "نقاط مضاعفة" : "شراء");

      if (!phone || amountLyd <= 0) {
        return jsonResponse({ error: "رقم الهاتف وقيمة الفاتورة مطلوبة." }, 400);
      }

      const earnedPoints = Math.max(1, Math.round(amountLyd * pointsPerLyd * multiplier));
      const rows = await sql`SELECT * FROM customers WHERE phone = ${phone}`;
      if (rows.length === 0) {
        return jsonResponse({ error: "العميل غير موجود." }, 404);
      }

      const customer = rows[0];
      const newPoints = customer.points + earnedPoints;
      const newSpent = Number(customer.total_spent_lyd) + amountLyd;
      const tierInfo = computeTier(newPoints);

      const updated = await sql`
        UPDATE customers
        SET points = ${newPoints},
            total_spent_lyd = ${newSpent},
            tier = ${tierInfo.tier}
        WHERE id = ${customer.id}
        RETURNING id, full_name, phone, points, total_spent_lyd, tier, created_at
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
          customer: { ...updated[0], ...tierInfo },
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
      const phone = normalizePhone(body.phone);
      const pointsToRedeem = parseInt(body.points, 10);
      const note = String(body.note || "").trim() || "استبدال نقاط";

      if (!phone || !pointsToRedeem || pointsToRedeem <= 0) {
        return jsonResponse({ error: "رقم الهاتف وعدد النقاط مطلوبان." }, 400);
      }

      const rows = await sql`SELECT * FROM customers WHERE phone = ${phone}`;
      if (rows.length === 0) {
        return jsonResponse({ error: "العميل غير موجود." }, 404);
      }

      const customer = rows[0];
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
        RETURNING id, full_name, phone, points, total_spent_lyd, tier, created_at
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
          customer: { ...updated[0], ...tierInfo },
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