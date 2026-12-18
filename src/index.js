import { neon, Pool } from "@neondatabase/serverless";
import { renderCustomerPage, renderRegistrationPage, renderStaffPage } from "./ui.js";
import { withPwaShell } from "./pwa.js";
import {
  buildClearSessionCookie,
  buildSessionCookie,
  clearFailedAttempts,
  createStaffSession,
  destroyAllStaffSessions,
  destroyStaffSession,
  getClientIp,
  getSecurityConfig,
  hashPin,
  isValidPinFormat,
  recordFailedAttempt,
  reserveAttempt,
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
  releaseLoginLookup,
  reserveLoginLookup,
  serializeCustomer,
} from "./qr.js";
import {
  applyEarnTransaction,
  applyRedeemTransaction,
  applyRefundReversal,
} from "./loyalty.js";
import { handleManager } from "./manager.js";
import { attachCustomerDevice, createCustomerSessionToken, customerSessionCookie, getCustomerSession, enqueueLoyaltyNotification, recordCashierVisit, recordDeviceLocation, runScheduledEngagement, isPushDeliveryReady } from "./engagement.js";

function createPoolTxRunner(databaseUrl) {
  return async (fn) => {
    const pool = new Pool({ connectionString: databaseUrl });
    try {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        // Fail (and roll back) rather than hang on a stuck row lock.
        await client.query("SET LOCAL lock_timeout = '5s'; SET LOCAL statement_timeout = '15s'");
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

const SECURITY_HEADERS = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "frame-ancestors 'self'; base-uri 'self'; object-src 'none'",
  "Permissions-Policy": "camera=(self), microphone=(), geolocation=(self)",
  "Referrer-Policy": "no-referrer",
  "Strict-Transport-Security": "max-age=31536000",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
};

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

function htmlResponse(html, status = 200, { audience = "internal" } = {}) {
  return new Response(withPwaShell(html, { audience }), {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      ...SECURITY_HEADERS,
    },
  });
}

function csvResponse(content, fileName) {
  const safeName = String(fileName || "report.csv").replace(/[^a-zA-Z0-9._-]/g, "");
  return new Response(content, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeName}"`,
      "Cache-Control": "no-store, private",
      ...SECURITY_HEADERS,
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
  const rate = await reserveAttempt(sql, adminIpKey);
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
      const attempt = await recordFailedAttempt(sql, adminIpKey, rate.attempt);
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

    try {

    // Customer engagement endpoints. Customer identity is taken only from the signed HttpOnly cookie.
    if (request.method === "GET" && pathname === "/api/engagement/config") {
      return jsonResponse({
        push_supported: isPushDeliveryReady(env),
        vapid_public_key: isPushDeliveryReady(env) ? env.VAPID_PUBLIC_KEY : null,
        location_monitoring: "foreground_only",
      });
    }

    if (request.method === "POST" && pathname.startsWith("/api/engagement/")) {
      const origin = request.headers.get("Origin");
      if (origin && origin !== url.origin) return jsonResponse({ error: "Cross-origin request rejected." }, 403);
      if (!env.CUSTOMER_SESSION_SECRET || String(env.CUSTOMER_SESSION_SECRET).length < 32) {
        return jsonResponse({ error: "خدمة إشعارات العملاء غير مهيأة حالياً." }, 503);
      }
      const session = await getCustomerSession(request, env);
      if (!session) return jsonResponse({ error: "انتهت جلسة العميل. يرجى تسجيل الدخول مجدداً." }, 401);

      const body = await request.json().catch(() => ({}));
      if (pathname === "/api/engagement/permissions") {
        const notificationAllowed = new Set(["granted", "denied", "default", "unsupported", "unknown"]);
        const geolocationAllowed = new Set(["granted", "denied", "prompt", "unsupported", "unknown"]);
        const notificationPermission = notificationAllowed.has(String(body.notification_permission)) ? String(body.notification_permission) : "unknown";
        const geolocationPermission = geolocationAllowed.has(String(body.geolocation_permission)) ? String(body.geolocation_permission) : "unknown";
        await sql(
          "UPDATE customer_devices SET notification_permission=$1,geolocation_permission=$2,last_seen_at=NOW(),updated_at=NOW() " +
          "WHERE device_id=$3 AND customer_id=$4",
          [notificationPermission, geolocationPermission, session.deviceId, session.customerId]
        );
        return jsonResponse({ ok: true });
      }

      if (pathname === "/api/engagement/subscription") {
        const subscription = body.subscription || {};
        const endpoint = String(subscription.endpoint || "");
        let parsedEndpoint;
        try { parsedEndpoint = new URL(endpoint); } catch {}
        const host = parsedEndpoint?.hostname?.toLowerCase() || "";
        const approvedHost = host === "fcm.googleapis.com" ||
          host === "updates.push.services.mozilla.com" ||
          host === "push.services.mozilla.com" ||
          host === "web.push.apple.com" ||
          host.endsWith(".notify.windows.com");
        const p256dh = String(subscription.keys?.p256dh || "");
        const auth = String(subscription.keys?.auth || "");
        if (!parsedEndpoint || parsedEndpoint.protocol !== "https:" || parsedEndpoint.port ||
            parsedEndpoint.username || parsedEndpoint.password || !approvedHost ||
            endpoint.length > 2048 || !/^[A-Za-z0-9_-]{40,200}$/.test(p256dh) ||
            !/^[A-Za-z0-9_-]{16,100}$/.test(auth)) {
          return jsonResponse({ error: "بيانات اشتراك الإشعارات غير صالحة أو من مزود غير مدعوم." }, 400);
        }
        const expiration = subscription.expirationTime ? new Date(subscription.expirationTime) : null;
        const expirationValue = expiration && Number.isFinite(expiration.getTime()) ? expiration.toISOString() : null;
        const [existingEndpoint] = await sql(
          "SELECT id,customer_id,device_id FROM push_subscriptions WHERE endpoint=$1",
          [endpoint]
        );
        const [existingDevice] = await sql(
          "SELECT id FROM push_subscriptions WHERE device_id=$1",
          [session.deviceId]
        );
        if (existingEndpoint && existingDevice && Number(existingEndpoint.id) !== Number(existingDevice.id)) {
          return jsonResponse({ error: "هذا الجهاز لديه اشتراك إشعارات آخر. ألغِ الاشتراك القديم من إعدادات المتصفح ثم أعد المحاولة." }, 409);
        }
        if (existingEndpoint) {
          // Cancel only when this browser subscription changes customer/device owner.
          // A normal sync on app resume must never discard that customer's pending messages.
          if (Number(existingEndpoint.customer_id) !== session.customerId ||
              existingEndpoint.device_id !== session.deviceId) {
            await sql(
              "UPDATE notification_outbox SET status='CANCELLED',claimed_at=NULL " +
              "WHERE subscription_id=$1 AND status IN ('PENDING','SENDING')",
              [existingEndpoint.id]
            );
          }
          await sql(
            "UPDATE push_subscriptions SET customer_id=$1,device_id=$2,p256dh=$3,auth=$4," +
            "expiration_time=$5,status='ACTIVE',revoked_at=NULL,updated_at=NOW() WHERE id=$6",
            [session.customerId,session.deviceId,p256dh,auth,expirationValue,existingEndpoint.id]
          );
        } else {
          await sql(
            "INSERT INTO push_subscriptions (customer_id,device_id,endpoint,p256dh,auth,expiration_time,status,updated_at) " +
            "VALUES ($1,$2,$3,$4,$5,$6,'ACTIVE',NOW()) " +
            "ON CONFLICT (device_id) DO UPDATE SET endpoint=EXCLUDED.endpoint,p256dh=EXCLUDED.p256dh," +
            "auth=EXCLUDED.auth,expiration_time=EXCLUDED.expiration_time,status='ACTIVE',revoked_at=NULL,updated_at=NOW() " +
            "WHERE push_subscriptions.customer_id=EXCLUDED.customer_id",
            [session.customerId, session.deviceId, endpoint, p256dh, auth, expirationValue]
          );
        }
        await sql(
          "UPDATE customer_devices SET notification_permission='granted',last_seen_at=NOW(),updated_at=NOW() " +
          "WHERE device_id=$1 AND customer_id=$2",
          [session.deviceId, session.customerId]
        );
        return jsonResponse({ ok: true });
      }

      if (pathname === "/api/engagement/location") {
        const result = await recordDeviceLocation(sql, session, body);
        return jsonResponse(result, result.status || 200);
      }

      if (pathname === "/api/engagement/unsubscribe") {
        await sql(
          "WITH revoked AS (" +
          " UPDATE push_subscriptions SET status='REVOKED',revoked_at=NOW(),updated_at=NOW() " +
          " WHERE device_id=$1 AND customer_id=$2 RETURNING id" +
          "), cancelled AS (" +
          " UPDATE notification_outbox o SET status='CANCELLED',claimed_at=NULL " +
          " FROM revoked r WHERE o.subscription_id=r.id AND o.status IN ('PENDING','SENDING') RETURNING o.id" +
          ") UPDATE customer_devices SET notification_permission='denied',updated_at=NOW() " +
          "WHERE device_id=$1 AND customer_id=$2",
          [session.deviceId, session.customerId]
        );
        return jsonResponse({ ok: true });
      }
    }

    if (pathname === "/manager" || pathname.startsWith("/api/manager/")) {
      return await handleManager(request, {
        sql, env, isHttps, requireAdminAuth, json: jsonResponse, html: htmlResponse, csv: csvResponse,
      });
    }

    // Customer-facing pages: only the customer card and self-registration.
    if (request.method === "GET" && pathname === "/") {
      return htmlResponse(renderCustomerPage({ brandName, currency }), 200, { audience: "customer" });
    }

    if (request.method === "GET" && pathname === "/register") {
      return htmlResponse(renderRegistrationPage({ brandName, currency }), 200, { audience: "customer" });
    }

    // Internal application pages: same underlying UI, with the full staff/manager navigation.
    // These dedicated URLs prevent internal users from accidentally switching to the customer shell.
    if (request.method === "GET" && pathname === "/internal/card") {
      return htmlResponse(renderCustomerPage({ brandName, currency }));
    }

    if (request.method === "GET" && pathname === "/internal/register") {
      return htmlResponse(renderRegistrationPage({ brandName, currency }));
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

      const ipKey = getClientIp(request);
      const rate = await reserveAttempt(sql, ipKey);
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

      const valid = await verifyPinHash(pin, config.pinSalt, config.pinHash);
      if (!valid) {
        const attempt = await recordFailedAttempt(sql, ipKey, rate.attempt);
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
        if (!enabled) {
          return jsonResponse({
            error: "لا يمكن تعطيل حماية PIN. يجب أن تبقى جميع عمليات الكاشير محمية.",
            pin_enabled: true,
          }, 409);
        }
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
        qrToken: body.qr_token, query: body.query, phone: body.phone,
        exact: action !== "inspect",
      });
      if (!lookup.ok) return jsonResponse({ error: lookup.error }, lookup.status);

      try {
        const customer = await txRunner(async (query) => {
          const locked = await query("SELECT * FROM customers WHERE id=$1 FOR UPDATE", [lookup.customer.id]);
          if (!locked.rows.length) throw Object.assign(new Error("العميل غير موجود."), { status: 404 });
          let current = locked.rows[0];

          if (action === "regenerate") {
            const token = generateQrToken();
            const changed = await query(
              "UPDATE customers SET qr_token=$1,qr_status='ACTIVE',qr_created_at=NOW(),qr_revoked_at=NULL " +
              "WHERE id=$2 RETURNING *",
              [token, current.id]
            );
            current = changed.rows[0];
            await query(
              "INSERT INTO customer_qr_history (customer_id,qr_token,action,actor_role) " +
              "VALUES ($1,$2,'REGENERATED','ADMIN')",
              [current.id, token]
            );
            return current;
          }

          if (!current.qr_token) {
            const token = generateQrToken();
            const changed = await query(
              "UPDATE customers SET qr_token=$1,qr_status='ACTIVE',qr_created_at=NOW(),qr_revoked_at=NULL " +
              "WHERE id=$2 RETURNING *",
              [token, current.id]
            );
            current = changed.rows[0];
            await query(
              "INSERT INTO customer_qr_history (customer_id,qr_token,action,actor_role) " +
              "VALUES ($1,$2,'CREATED','ADMIN')",
              [current.id, token]
            );
          }

          if (action === "revoke") {
            const changed = await query(
              "UPDATE customers SET qr_status='REVOKED',qr_revoked_at=NOW() WHERE id=$1 RETURNING *",
              [current.id]
            );
            current = changed.rows[0];
            await query(
              "INSERT INTO customer_qr_history (customer_id,qr_token,action,actor_role) " +
              "VALUES ($1,$2,'REVOKED','ADMIN')",
              [current.id, current.qr_token]
            );
          } else if (action === "reactivate") {
            const changed = await query(
              "UPDATE customers SET qr_status='ACTIVE',qr_revoked_at=NULL WHERE id=$1 RETURNING *",
              [current.id]
            );
            current = changed.rows[0];
            await query(
              "INSERT INTO customer_qr_history (customer_id,qr_token,action,actor_role) " +
              "VALUES ($1,$2,'REACTIVATED','ADMIN')",
              [current.id, current.qr_token]
            );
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
    }

    // API: Register new customer (Public self-service; no verification step)
    if (request.method === "POST" && pathname === "/api/register") {
      const ipKey = getClientIp(request);
      const rate = await checkAndIncrementRegRateLimit(sql, ipKey);
      if (!rate.allowed) {
        return jsonResponse(
          { error: "تم تجاوز الحد المسموح. يرجى المحاولة بعد " + rate.retryAfterSeconds + " ثانية." },
          429
        );
      }
      const body = await request.json().catch(() => ({}));
      const fullName = String(body.full_name || "").trim();
      const phone = normalizePhone(body.phone);
      const email = String(body.email || "").trim().toLowerCase() || null;
      const dobRaw = String(body.date_of_birth || "").trim() || null;
      const acceptedTerms = body.accept_terms === undefined ? true : Boolean(body.accept_terms);

      if (!fullName || fullName.length < 2 || !isValidPhone(phone)) {
        return jsonResponse({ error: "الاسم الكامل ورقم الهاتف الصحيح مطلوبان." }, 400);
      }
      if (!isValidEmail(email)) return jsonResponse({ error: "صيغة البريد الإلكتروني غير صحيحة." }, 400);
      if (!isValidDob(dobRaw)) return jsonResponse({ error: "تاريخ الميلاد غير صحيح." }, 400);
      if (!acceptedTerms) {
        return jsonResponse({ error: "يرجى الموافقة على سياسة الخصوصية وشروط برنامج الولاء." }, 400);
      }

      const candidates = phoneCandidates(phone);
      try {
        const result = await txRunner(async (query) => {
          const matches = await query(
            "SELECT * FROM customers WHERE phone = ANY($1) ORDER BY id LIMIT 3 FOR UPDATE",
            [candidates]
          );
          if (matches.rows.length > 1) {
            throw Object.assign(
              new Error("يوجد أكثر من سجل لهذا الرقم بصيغ مختلفة. يرجى مراجعتها يدوياً قبل التسجيل."),
              { status: 409 }
            );
          }
          if (matches.rows.length === 1) {
            // Never disclose an existing customer's card or regenerate its QR merely
            // because an unauthenticated visitor knows the phone number.
            return { duplicate: true };
          }

          const qrToken = generateQrToken();
          const inserted = await query(
            "INSERT INTO customers (full_name,phone,email,date_of_birth,terms_accepted_at,points," +
            "total_spent_lyd,tier,qr_token,qr_status,qr_created_at) " +
            "VALUES ($1,$2,$3,$4,NOW(),0,0,'برونزي',$5,'ACTIVE',NOW()) " +
            "ON CONFLICT (phone) DO NOTHING RETURNING *",
            [fullName, phone, email, dobRaw, qrToken]
          );
          if (!inserted.rows.length) {
            const concurrent = await query(
              "SELECT * FROM customers WHERE phone=$1 FOR UPDATE",
              [phone]
            );
            if (!concurrent.rows.length) {
              throw Object.assign(new Error("تعذر تأكيد نتيجة التسجيل المتزامن. يرجى إعادة المحاولة."), { status: 503 });
            }
            return { duplicate: true };
          }

          const customer = inserted.rows[0];
          await query(
            "INSERT INTO customer_qr_history (customer_id,qr_token,action,actor_role) " +
            "VALUES ($1,$2,'CREATED','SELF_SERVICE')",
            [customer.id, qrToken]
          );
          return { customer, duplicate: false };
        });
        if (result.duplicate) {
          return jsonResponse({
            error: "هذا الرقم مسجل مسبقاً. سجّل الدخول من جهاز مرتبط بالعضوية أو اطلب من الكاشير ربط جهازك بعد التحقق من بطاقة العضوية.",
          }, 409);
        }
        let deviceId = null;
        const sessionHeaders = {};
        if (env.CUSTOMER_SESSION_SECRET) {
          try {
            deviceId = await attachCustomerDevice(sql, result.customer.id, body.device_id, {
              notification_permission: body.notification_permission,
              geolocation_permission: body.geolocation_permission,
            }, { allowCreate: !result.duplicate });
            // Phone-only recovery may not prove ownership of a device. Only issue a
            // signed session when attachCustomerDevice confirms a customer-owned device.
            if (deviceId) {
              const token = await createCustomerSessionToken(result.customer.id, deviceId, env);
              sessionHeaders["Set-Cookie"] = customerSessionCookie(token, isHttps);
            }
          } catch (sessionError) {
            console.error(JSON.stringify({ event: "customer_session_issue_failed", message: sessionError.message }));
          }
        }
        return jsonResponse({
          ...(result.duplicate ? {
            duplicate: true,
            message: "هذا الرقم مسجل مسبقاً. تم استرجاع بطاقة العميل ورمز QR الخاص به."
          } : {}),
          customer: serializeCustomer(result.customer, { scope: "customer" }),
          customer_device_id: deviceId,
        }, result.duplicate ? 200 : 201, sessionHeaders);
      } catch (err) {
        if (err.status) return jsonResponse({ error: err.message }, err.status);
        if (err.code === "23505" && err.constraint === "customers_phone_key") {
          return jsonResponse({ error: "هذا الرقم مسجل مسبقاً. يرجى تسجيل الدخول لاسترجاع البطاقة." }, 409);
        }
        console.error(JSON.stringify({ event: "customer_registration_error", message: err.message }));
        return jsonResponse({ error: "تعذر إتمام التسجيل. يرجى المحاولة مجدداً." }, 500);
      }
    }

    // API: Customer login requires a device previously enrolled at registration
    // or explicitly paired by an authenticated cashier. Phone number alone is not proof.
    if (request.method === "POST" && pathname === "/api/login") {
      const body = await request.json().catch(() => ({}));
      const phone = normalizePhone(body.phone);
      const candidates = phoneCandidates(body.phone);
      if (!phone || candidates.length === 0) {
        return jsonResponse({ error: "يرجى إدخال رقم الهاتف." }, 400);
      }

      if (!env.CUSTOMER_SESSION_SECRET || String(env.CUSTOMER_SESSION_SECRET).length < 32) {
        return jsonResponse({ error: "خدمة تسجيل الدخول غير مهيأة حالياً. يرجى مراجعة المتجر." }, 503);
      }

      const ip = getClientIp(request);
      const rate = await reserveLoginLookup(sql, ip);
      if (!rate.allowed) {
        return jsonResponse(
          { error: "تم تجاوز الحد المسموح. يرجى المحاولة بعد " + rate.retryAfterSeconds + " ثانية." },
          429
        );
      }

      const rows = await sql`SELECT * FROM customers WHERE phone = ANY(${candidates}) ORDER BY id LIMIT 2`;
      // Keep the response identical for unknown members, ambiguous phone records, and
      // unpaired devices so the endpoint cannot be used to enumerate customer accounts.
      if (rows.length !== 1) {
        return jsonResponse({
          error: "تعذر التحقق من العضوية أو ربط هذا الجهاز. اطلب مساعدة الكاشير بعد إبراز بطاقة العضوية.",
        }, 403);
      }

      let deviceId = null;
      try {
        deviceId = await attachCustomerDevice(sql, rows[0].id, body.device_id, {
          notification_permission: body.notification_permission,
          geolocation_permission: body.geolocation_permission,
        });
      } catch (sessionError) {
        console.error(JSON.stringify({ event: "customer_device_validation_failed", message: sessionError.message }));
        return jsonResponse({ error: "تعذر التحقق من هذا الجهاز حالياً. يرجى المحاولة لاحقاً." }, 503);
      }
      if (!deviceId) {
        return jsonResponse({
          error: "تعذر التحقق من العضوية أو ربط هذا الجهاز. اطلب مساعدة الكاشير بعد إبراز بطاقة العضوية.",
        }, 403);
      }

      let token;
      try {
        token = await createCustomerSessionToken(rows[0].id, deviceId, env);
      } catch (sessionError) {
        console.error(JSON.stringify({ event: "customer_session_issue_failed", message: sessionError.message }));
        return jsonResponse({ error: "تعذر إنشاء جلسة آمنة لهذا الجهاز." }, 503);
      }

      await releaseLoginLookup(sql, ip);
      const ensured = await ensureCustomerQr(txRunner, rows[0].id, "CUSTOMER_DEVICE_LOGIN");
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
        customer_device_id: deviceId,
      }, 200, { "Set-Cookie": customerSessionCookie(token, isHttps) });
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

      try { await recordCashierVisit(sql, found.customer.id); }
      catch (visitError) { console.error(JSON.stringify({ event: "cashier_visit_log_failed", message: visitError.message })); }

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

    // API: Cashier-approved pairing for an existing customer's new device.
    if (request.method === "POST" && pathname === "/api/staff/device/pair") {
      const guard = await requireStaffAuth(request, sql, env, isHttps);
      if (!guard.ok) return guard.response;

      const body = await request.json().catch(() => ({}));
      const deviceId = String(body.device_id || "").trim();
      if (!/^[A-Za-z0-9_-]{20,100}$/.test(deviceId)) {
        return jsonResponse({ error: "رمز ربط الجهاز غير صالح." }, 400, guard.sessionHeaders);
      }
      const found = await identifyCustomer(sql, {
        qrToken: body.qr_token,
        query: body.query,
        phone: body.phone,
        exact: true,
      });
      if (!found.ok) {
        return jsonResponse({ error: found.error }, found.status, guard.sessionHeaders);
      }

      const [existing] = await sql(
        "SELECT customer_id FROM customer_devices WHERE device_id=$1",
        [deviceId]
      );
      if (existing && Number(existing.customer_id) !== Number(found.customer.id)) {
        return jsonResponse({ error: "رمز الجهاز مرتبط بعضوية أخرى ولا يمكن نقله." }, 409, guard.sessionHeaders);
      }
      if (!existing) {
        await sql(
          "INSERT INTO customer_devices (device_id,customer_id,notification_permission,geolocation_permission) " +
          "VALUES ($1,$2,'unknown','unknown') ON CONFLICT (device_id) DO NOTHING",
          [deviceId, found.customer.id]
        );
      }
      const [confirmed] = await sql(
        "SELECT customer_id FROM customer_devices WHERE device_id=$1",
        [deviceId]
      );
      if (!confirmed || Number(confirmed.customer_id) !== Number(found.customer.id)) {
        return jsonResponse({ error: "تعذر ربط الجهاز بالعضوية؛ أعد المحاولة." }, 409, guard.sessionHeaders);
      }
      return jsonResponse({
        ok: true,
        message: "تم ربط الجهاز بالعضوية. يمكن للعميل تسجيل الدخول الآن من جهازه.",
        customer: serializeCustomer(found.customer, { scope: "staff" }),
      }, 200, guard.sessionHeaders);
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
        exact: true,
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
          operationId: body.operation_id,
        });
        if (!result.duplicate) {
          try { await enqueueLoyaltyNotification(sql, result.transaction); }
          catch (notificationError) { console.error(JSON.stringify({ event: "loyalty_notification_enqueue_failed", message: notificationError.message })); }
        }
        return jsonResponse(
          {
            customer: serializeCustomer(result.customer, { scope: "staff" }),
            earned_points: result.earnedPoints,
            duplicate: result.duplicate,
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
        exact: true,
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
          operationId: body.operation_id,
        });
        if (!result.duplicate) {
          try { await enqueueLoyaltyNotification(sql, result.transaction); }
          catch (notificationError) { console.error(JSON.stringify({ event: "loyalty_notification_enqueue_failed", message: notificationError.message })); }
        }
        return jsonResponse(
          {
            customer: serializeCustomer(result.customer, { scope: "staff" }),
            redeemed_points: result.redeemedPoints,
            duplicate: result.duplicate,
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
      if (!rawTxId) {
        return jsonResponse(
          { error: "يجب تحديد رقم العملية الأصلي من سجل العمليات قبل تنفيذ المرتجع." },
          400,
          guard.sessionHeaders
        );
      }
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
        exact: true,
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
        try { await enqueueLoyaltyNotification(sql, result.transaction); }
        catch (notificationError) { console.error(JSON.stringify({ event: "loyalty_notification_enqueue_failed", message: notificationError.message })); }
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
  async scheduled(controller, env, ctx) {
    if (!env.DATABASE_URL) {
      console.error(JSON.stringify({
        event: "scheduled_engagement_skipped",
        reason: "DATABASE_URL_NOT_CONFIGURED",
        cron: controller?.cron || null,
      }));
      return;
    }

    const sql = neon(env.DATABASE_URL);
    ctx.waitUntil((async () => {
      try {
        // Campaigns and automatic events must still be queued when VAPID is absent.
        // runScheduledEngagement keeps outbox delivery pending until both keys exist.
        const result = await runScheduledEngagement(sql, env);
        console.log(JSON.stringify({
          event: "scheduled_engagement_completed",
          cron: controller?.cron || null,
          scheduled: result.scheduled,
          delivered: result.delivered,
          vapid_configured: isPushDeliveryReady(env),
        }));
      } catch (error) {
        console.error(JSON.stringify({
          event: "scheduled_engagement_failed",
          cron: controller?.cron || null,
          stage: error?.engagementStage || "unknown",
          message: error?.message || String(error),
        }));
      }
    })());
  },
};