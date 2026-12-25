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
  sha256Hex,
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
  applyRedeemTransaction,
  applyRefundReversal,
  isJanuary2027RegistrationBonusEligible,
  JANUARY_2027_REGISTRATION_BONUS_POINTS,
} from "./loyalty.js";
import { handleManager } from "./manager.js";
import { handleAppUpdate } from "./app-update.js";
import {
  clearCustomerPinAttempts, clearCustomerSessionCookie, createCustomerSession,
  customerPinAttemptKey, destroyCustomerSession, isCustomerPinValid, newCustomerSecret,
  recordCustomerPinFailure, reserveCustomerPinAttempt, validateCustomerSession,
} from "./customer-security.js";
import { createSaleInvoice } from "./sales.js";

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
  "Permissions-Policy": "camera=(self), microphone=(), geolocation=()",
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

    // App-update checks and APK downloads are public and do not need a database connection.
    const appUpdateResponse = await handleAppUpdate(request);
    if (appUpdateResponse) return appUpdateResponse;

    const brandName = env.BRAND_NAME || "نفائس الدار";
    const currency = env.CURRENCY || "د.ل";

    // Customer-facing shell pages are static HTML and remain available during database
    // outages, including on isolated Cloudflare Previews without production credentials.
    if (request.method === "GET" && pathname === "/") {
      return htmlResponse(renderCustomerPage({ brandName, currency }), 200, { audience: "customer" });
    }

    if (request.method === "GET" && pathname === "/register") {
      return htmlResponse(renderRegistrationPage({ brandName, currency }), 200, { audience: "customer" });
    }

    if (!env.DATABASE_URL) {
      return jsonResponse({ error: "DATABASE_URL is not configured." }, 500);
    }

    const sql = neon(env.DATABASE_URL);
    const txRunner = createPoolTxRunner(env.DATABASE_URL);

    try {

    if (pathname === "/manager" || pathname.startsWith("/api/manager/")) {
      return await handleManager(request, {
        sql, env, isHttps, requireAdminAuth, json: jsonResponse, html: htmlResponse, csv: csvResponse,
      });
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

    // API: Register new customer with a six-digit customer PIN (no SMS/OTP).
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
      const pin = String(body.pin || "");
      const pinConfirmation = String(body.pin_confirmation || "");
      const acceptedTerms = body.accept_terms === undefined ? true : Boolean(body.accept_terms);

      if (!fullName || fullName.length < 2 || !isValidPhone(phone)) {
        return jsonResponse({ error: "الاسم الكامل ورقم الهاتف الصحيح مطلوبان." }, 400);
      }
      if (!isValidEmail(email)) return jsonResponse({ error: "صيغة البريد الإلكتروني غير صحيحة." }, 400);
      if (!isValidDob(dobRaw)) return jsonResponse({ error: "تاريخ الميلاد غير صحيح." }, 400);
      if (!isCustomerPinValid(pin) || pin !== pinConfirmation) {
        return jsonResponse({ error: "أنشئ رمز PIN من 6 أرقام وأعد إدخاله بصورة متطابقة." }, 400);
      }
      if (!acceptedTerms) {
        return jsonResponse({ error: "يرجى الموافقة على سياسة الخصوصية وشروط برنامج الولاء." }, 400);
      }

      const { saltHex, hashHex } = await hashPin(pin);
      const candidates = phoneCandidates(phone);
      try {
        const result = await txRunner(async (query) => {
          const matches = await query(
            "SELECT id FROM customers WHERE phone = ANY($1) ORDER BY id LIMIT 3 FOR UPDATE",
            [candidates]
          );
          if (matches.rows.length > 1) {
            throw Object.assign(
              new Error("يوجد أكثر من سجل لهذا الرقم بصيغ مختلفة. يرجى مراجعتها يدوياً قبل التسجيل."),
              { status: 409 }
            );
          }
          if (matches.rows.length === 1) {
            throw Object.assign(
              new Error("هذا الرقم مسجل مسبقاً. سجّل الدخول باستخدام PIN أو اطلب رمز تفعيل آمن من الكاشير."),
              { status: 409 }
            );
          }

          const qrToken = generateQrToken();
          const inserted = await query(
            "INSERT INTO customers (full_name,phone,email,date_of_birth,terms_accepted_at,points," +
            "total_spent_lyd,tier,qr_token,qr_status,qr_created_at,customer_pin_hash,customer_pin_salt,customer_pin_version) " +
            "VALUES ($1,$2,$3,$4,NOW(),0,0,'برونزي',$5,'ACTIVE',NOW(),$6,$7,'PBKDF2-SHA256-100000-v1') " +
            "ON CONFLICT (phone) DO NOTHING RETURNING *",
            [fullName,phone,email,dobRaw,qrToken,hashHex,saltHex]
          );
          if (!inserted.rows.length) {
            throw Object.assign(new Error("هذا الرقم مسجل مسبقاً. استخدم تسجيل الدخول بدلاً من إنشاء سجل جديد."), { status: 409 });
          }

          let customer = inserted.rows[0];
          await query(
            "INSERT INTO customer_qr_history (customer_id,qr_token,action,actor_role) " +
            "VALUES ($1,$2,'CREATED','SELF_SERVICE')",
            [customer.id,qrToken]
          );
          await query(
            "INSERT INTO customer_pin_audit(customer_id,action,actor_role) VALUES ($1,'CREATED','CUSTOMER')",
            [customer.id]
          );

          const promo = await query(
            "SELECT (NOW() AT TIME ZONE 'Africa/Tripoli')::date::text AS shop_date",
            []
          );
          const bonusPoints = isJanuary2027RegistrationBonusEligible(promo.rows[0]?.shop_date)
            ? JANUARY_2027_REGISTRATION_BONUS_POINTS
            : 0;
          if (bonusPoints > 0) {
            const bonusUpdate = await query(
              "UPDATE customers SET points=points+$1,tier='برونزي' WHERE id=$2 RETURNING *",
              [bonusPoints,customer.id]
            );
            customer = bonusUpdate.rows[0];
            await query(
              "INSERT INTO transactions(customer_id,tx_type,amount_lyd,points_delta,note,operation_id) " +
              "VALUES ($1,'BONUS',0,$2,'هدية التسجيل لشهر يناير 2027',$3)",
              [customer.id,bonusPoints,"REG_JAN_2027_25_" + customer.id]
            );
          }
          return { customer, bonusPoints };
        });

        const session = await createCustomerSession(sql,result.customer.id,isHttps);
        const txs = await sql\`
          SELECT id,tx_type,amount_lyd,points_delta,note,created_at
          FROM transactions WHERE customer_id=\${result.customer.id}
          ORDER BY id DESC LIMIT 20
        \`;
        return jsonResponse({
          customer: serializeCustomer(result.customer,{scope:"customer"}),
          transactions: txs,
          registration_bonus_points: result.bonusPoints,
          message: result.bonusPoints
            ? "تم التسجيل بنجاح وإضافة هدية التسجيل: 25 نقطة."
            : "تم التسجيل بنجاح وإصدار بطاقة العضوية."
        },201,{"Set-Cookie":session.cookie});
      } catch (err) {
        if (err.status) return jsonResponse({ error: err.message },err.status);
        if (err.code === "23505" && err.constraint === "customers_phone_key") {
          return jsonResponse({ error: "هذا الرقم مسجل مسبقاً. استخدم تسجيل الدخول بدلاً من إنشاء سجل جديد." },409);
        }
        console.error(JSON.stringify({event:"customer_registration_error",message:err.message}));
        return jsonResponse({error:"تعذر إتمام التسجيل. يرجى المحاولة مجدداً."},500);
      }
    }

    // API: Customer PIN login. Existing PIN-less customers must enroll through a cashier-issued code.
    if (request.method === "POST" && pathname === "/api/login") {
      const body = await request.json().catch(() => ({}));
      const phone = normalizePhone(body.phone);
      const candidates = phoneCandidates(body.phone);
      const pin = String(body.pin || "");
      if (!phone || !candidates.length || !isCustomerPinValid(pin)) {
        return jsonResponse({error:"يرجى إدخال رقم الهاتف ورمز PIN المكوّن من 6 أرقام."},400);
      }

      const attemptKey = await customerPinAttemptKey(getClientIp(request),phone);
      const rate = await reserveCustomerPinAttempt(sql,attemptKey);
      if (!rate.allowed) {
        return jsonResponse(
          {error:"تم قفل المحاولة مؤقتاً. يرجى المحاولة بعد "+rate.retryAfterSeconds+" ثانية."},
          429
        );
      }

      const rows = await sql\`SELECT * FROM customers WHERE phone=ANY(\${candidates}) ORDER BY id LIMIT 2\`;
      if (rows.length !== 1) {
        await recordCustomerPinFailure(sql,attemptKey);
        return jsonResponse({error:"تعذر تسجيل الدخول. تحقق من رقم الهاتف ورمز PIN."},401);
      }
      const existing = rows[0];
      if (!existing.customer_pin_hash || !existing.customer_pin_salt) {
        return jsonResponse({
          error:"لم يتم إعداد PIN لهذا الحساب القديم. اطلب رمز تفعيل لمرة واحدة من الكاشير.",
          requires_pin_enrollment:true
        },428);
      }
      if (existing.customer_pin_version !== "PBKDF2-SHA256-100000-v1") {
        return jsonResponse({error:"إصدار حماية PIN غير مدعوم. يرجى مراجعة الكاشير لإعادة ضبط الرمز."},409);
      }
      const verified = await verifyPinHash(pin,existing.customer_pin_salt,existing.customer_pin_hash);
      if (!verified) {
        const failure = await recordCustomerPinFailure(sql,attemptKey);
        const locked = failure?.locked_until && new Date(failure.locked_until).getTime()>Date.now();
        return jsonResponse(
          {error:locked?"تم قفل المحاولة مؤقتاً لمدة 5 دقائق.":"تعذر تسجيل الدخول. تحقق من رقم الهاتف ورمز PIN."},
          locked?429:401
        );
      }
      await clearCustomerPinAttempts(sql,attemptKey);
      const ensured = await ensureCustomerQr(txRunner,existing.id,"CUSTOMER_LOGIN");
      const customerRow = {...existing,...ensured};
      const session = await createCustomerSession(sql,customerRow.id,isHttps);
      const txs = await sql\`
        SELECT id,tx_type,amount_lyd,points_delta,note,created_at
        FROM transactions WHERE customer_id=\${customerRow.id}
        ORDER BY id DESC LIMIT 20
      \`;
      return jsonResponse(
        {customer:serializeCustomer(customerRow,{scope:"customer"}),transactions:txs},
        200,
        {"Set-Cookie":session.cookie}
      );
    }

    // API: Existing customers enroll or reset a PIN using a one-time code from an authenticated cashier.
    if (request.method === "POST" && pathname === "/api/customer/pin/enroll") {
      const body = await request.json().catch(() => ({}));
      const phone = normalizePhone(body.phone);
      const pin = String(body.pin || "");
      const pinConfirmation = String(body.pin_confirmation || "");
      const enrollmentCode = String(body.enrollment_code || "").trim().toLowerCase();
      if (!phone || !/^[0-9a-f]{48}$/.test(enrollmentCode) ||
          !isCustomerPinValid(pin) || pin !== pinConfirmation) {
        return jsonResponse({error:"رقم الهاتف أو رمز التفعيل أو PIN غير صالح."},400);
      }
      const attemptKey = await customerPinAttemptKey(getClientIp(request),phone);
      const rate = await reserveCustomerPinAttempt(sql,attemptKey);
      if (!rate.allowed) return jsonResponse({error:"تم قفل المحاولة مؤقتاً."},429);
      const candidates = phoneCandidates(phone);
      const {saltHex:newSalt,hashHex:newHash} = await hashPin(pin);
      try {
        const customer = await txRunner(async (query) => {
          const matches = await query(
            "SELECT * FROM customers WHERE phone=ANY($1) ORDER BY id LIMIT 2 FOR UPDATE",
            [candidates]
          );
          if (matches.rows.length!==1) throw Object.assign(new Error("تعذر العثور على حساب مطابق."),{status:404});
          const row=matches.rows[0];
          const tokenHash=await sha256Hex(enrollmentCode);
          const enrollment=await query(
            "SELECT token_hash FROM customer_pin_enrollments WHERE token_hash=$1 AND customer_id=$2 " +
            "AND consumed_at IS NULL AND expires_at>NOW() FOR UPDATE",
            [tokenHash,row.id]
          );
          if (!enrollment.rows.length) throw Object.assign(new Error("رمز التفعيل غير صالح أو انتهت صلاحيته."),{status:403});
          const action=row.customer_pin_hash?"RESET":"FIRST_ENROLLMENT";
          const updated=await query(
            "UPDATE customers SET customer_pin_hash=$1,customer_pin_salt=$2,"+
            "customer_pin_version='PBKDF2-SHA256-100000-v1' WHERE id=$3 RETURNING *",
            [newHash,newSalt,row.id]
          );
          await query("UPDATE customer_pin_enrollments SET consumed_at=NOW() WHERE token_hash=$1",[tokenHash]);
          await query(
            "INSERT INTO customer_pin_audit(customer_id,action,actor_role) VALUES ($1,$2,'CUSTOMER_WITH_CASHIER_CODE')",
            [row.id,action]
          );
          return updated.rows[0];
        });
        await clearCustomerPinAttempts(sql,attemptKey);
        const session=await createCustomerSession(sql,customer.id,isHttps);
        return jsonResponse(
          {customer:serializeCustomer(customer,{scope:"customer"}),message:"تم إعداد رمز PIN وتفعيل حسابك بنجاح."},
          200,{"Set-Cookie":session.cookie}
        );
      } catch(error) {
        if(error.status) return jsonResponse({error:error.message},error.status);
        console.error(JSON.stringify({event:"customer_pin_enrollment_error",message:error.message}));
        return jsonResponse({error:"تعذر إعداد PIN. حاول مجدداً."},500);
      }
    }

    // API: Restore the current authenticated customer account.
    if (request.method === "GET" && pathname === "/api/customer/session") {
      const session=await validateCustomerSession(sql,request);
      if(!session.ok) return jsonResponse({authenticated:false},401,{"Set-Cookie":clearCustomerSessionCookie({secure:isHttps})});
      const rows=await sql\`SELECT * FROM customers WHERE id=\${session.customerId}\`;
      if(!rows.length) return jsonResponse({authenticated:false},401,{"Set-Cookie":clearCustomerSessionCookie({secure:isHttps})});
      const txs=await sql\`
        SELECT id,tx_type,amount_lyd,points_delta,note,created_at
        FROM transactions WHERE customer_id=\${session.customerId}
        ORDER BY id DESC LIMIT 20
      \`;
      return jsonResponse({authenticated:true,customer:serializeCustomer(rows[0],{scope:"customer"}),transactions:txs});
    }

    if (request.method === "POST" && pathname === "/api/customer/logout") {
      await destroyCustomerSession(sql,request);
      return jsonResponse({ok:true},200,{"Set-Cookie":clearCustomerSessionCookie({secure:isHttps})});
    }

    if (request.method === "GET" && pathname === "/api/customer/vouchers") {
      const session=await validateCustomerSession(sql,request);
      if(!session.ok) return jsonResponse({error:"يرجى تسجيل الدخول."},401);
      const vouchers=await sql\`
        SELECT id,voucher_code,face_value_lyd,remaining_value_lyd,status,issued_at
        FROM vouchers WHERE customer_id=\${session.customerId}
        ORDER BY issued_at DESC,id DESC
      \`;
      return jsonResponse({vouchers});
    }

    // API: Issue a one-time customer PIN enrollment/reset code after in-person identification.
    if (request.method === "POST" && pathname === "/api/staff/customer-pin/enrollment") {
      const guard=await requireStaffAuth(request,sql,env,isHttps);
      if(!guard.ok) return guard.response;
      const body=await request.json().catch(()=>({}));
      const found=await identifyCustomer(sql,{qrToken:body.qr_token,query:body.query,phone:body.phone,exact:true});
      if(!found.ok) return jsonResponse({error:found.error,qr_status:found.qr_status},found.status,guard.sessionHeaders);
      const enrollmentCode=newCustomerSecret();
      const tokenHash=await sha256Hex(enrollmentCode);
      await sql\`
        INSERT INTO customer_pin_enrollments(token_hash,customer_id,created_by,expires_at)
        VALUES (\${tokenHash},\${found.customer.id},'CASHIER',NOW()+INTERVAL '15 minutes')
      \`;
      return jsonResponse(
        {enrollment_code:enrollmentCode,expires_in_seconds:900,message:"اعرض رمز التفعيل للعميل لإعداد PIN جديد. لا يمكن استخدام الرمز مرة أخرى."},
        201,guard.sessionHeaders
      );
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
      const vouchers = await sql`
        SELECT id,voucher_code,face_value_lyd,remaining_value_lyd,status,issued_at
        FROM vouchers WHERE customer_id=${found.customer.id}
        ORDER BY issued_at DESC,id DESC LIMIT 100
      `;

      return jsonResponse(
        {
          customer: serializeCustomer(found.customer, { scope: "staff" }),
          transactions: txs,
          vouchers,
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
        const result = await createSaleInvoice(txRunner, {
          customerId: found.customer.id,
          amountLyd: rawAmount,
          discountLyd: String(body.discount_lyd ?? "0"),
          voucherCode: body.voucher_code,
          multiplier: body.multiplier,
          paymentMethod: body.payment_method,
          note,
          operationId: body.operation_id,
        });
        return jsonResponse(
          {
            customer: serializeCustomer(result.customer, { scope: "staff" }),
            earned_points: result.earnedPoints,
            duplicate: result.duplicate,
            invoice: result.invoice,
            voucher_applied_lyd: result.voucherAppliedLyd,
            voucher_remaining_lyd: result.voucherRemainingLyd,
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

      const note = String(body.note || "").trim();

      try {
        const result = await applyRedeemTransaction(txRunner, {
          customerId: found.customer.id,
          pointsToRedeem,
          note,
          operationId: body.operation_id,
        });
        return jsonResponse(
          {
            customer: serializeCustomer(result.customer, { scope: "staff" }),
            redeemed_points: result.redeemedPoints,
            voucher_count: result.voucherCount,
            voucher_value_lyd: result.voucherValueLyd,
            vouchers: result.vouchers,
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
        const vouchers = await sql`
          SELECT id,voucher_code,face_value_lyd,remaining_value_lyd,status,issued_at
          FROM vouchers WHERE customer_id=${found.customer.id}
          ORDER BY issued_at DESC,id DESC
        `;
        return jsonResponse(
          {
            customer: serializeCustomer(result.customer, { scope: "staff" }),
            reversed_points: result.reversedPoints,
            reversed_tx_id: result.reversedTxId,
            restored_voucher_lyd: result.restoredVoucherLyd || 0,
            cancelled_voucher_lyd: result.cancelledVoucherLyd || 0,
            vouchers,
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