import { sha256Hex } from "./auth.js";
import { toAsciiDigits } from "./qr.js";

const COOKIE = "nafaes_customer_sid";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;
const FAILED_LIMIT = 5;
const LOCK_SECONDS = 300;

function hex(bytes) {
  return Array.from(bytes).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function normalizeCustomerPin(pin) {
  return toAsciiDigits(pin);
}

export function isCustomerPinValid(pin) {
  return /^\d{6}$/.test(normalizeCustomerPin(pin));
}

export function newCustomerSecret(bytes = 24) {
  return hex(crypto.getRandomValues(new Uint8Array(bytes)));
}

export function parseCustomerSessionCookie(request) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";").map((value) => value.trim())) {
    if (part.startsWith(COOKIE + "=")) return part.slice(COOKIE.length + 1);
  }
  return null;
}

export function customerSessionCookie(token, { secure = true, maxAge = SESSION_TTL_SECONDS } = {}) {
  return COOKIE + "=" + token + "; Path=/; HttpOnly;" +
    (secure ? " Secure;" : "") + " SameSite=Strict; Max-Age=" + maxAge;
}

export function clearCustomerSessionCookie({ secure = true } = {}) {
  return customerSessionCookie("", { secure, maxAge: 0 });
}

export async function createCustomerSession(sql, customerId, secure = true) {
  const token = newCustomerSecret();
  const tokenHash = await sha256Hex(token);
  await sql`DELETE FROM customer_sessions WHERE expires_at <= NOW()`;
  await sql`
    INSERT INTO customer_sessions(token_hash,customer_id,expires_at)
    VALUES (${tokenHash},${customerId},NOW()+make_interval(secs => ${SESSION_TTL_SECONDS}::int))
  `;
  return { cookie: customerSessionCookie(token, { secure }), expiresIn: SESSION_TTL_SECONDS };
}

export async function validateCustomerSession(sql, request) {
  const token = parseCustomerSessionCookie(request);
  if (!token || !/^[0-9a-f]{48}$/.test(token)) return { ok: false, reason: "missing" };
  const tokenHash = await sha256Hex(token);
  const rows = await sql`
    UPDATE customer_sessions
    SET last_activity_at=NOW(),
        expires_at=NOW()+make_interval(secs => ${SESSION_TTL_SECONDS}::int)
    WHERE token_hash=${tokenHash} AND expires_at>NOW()
    RETURNING customer_id
  `;
  return rows.length ? { ok: true, customerId: Number(rows[0].customer_id) } : { ok: false, reason: "expired" };
}

export async function destroyCustomerSession(sql, request) {
  const token = parseCustomerSessionCookie(request);
  if (token && /^[0-9a-f]{48}$/.test(token)) {
    await sql`DELETE FROM customer_sessions WHERE token_hash=${await sha256Hex(token)}`;
  }
}

export async function customerPinIpAttemptKey(ip) {
  return sha256Hex("customer-pin-ip|" + String(ip || "unknown"));
}

export async function customerPinPhoneAttemptKey(normalizedPhone) {
  return sha256Hex("customer-pin-phone|" + String(normalizedPhone || ""));
}

async function reserveCustomerPinAttempt(sql, attemptKey, limit) {
  const rows = await sql`
    INSERT INTO customer_pin_attempts(attempt_key,failed_count,window_started_at,locked_until,updated_at)
    VALUES (${attemptKey},1,NOW(),NULL,NOW())
    ON CONFLICT(attempt_key) DO UPDATE SET
      failed_count=CASE
        WHEN customer_pin_attempts.window_started_at < NOW()-INTERVAL '10 minutes' THEN 1
        WHEN customer_pin_attempts.locked_until>NOW() THEN customer_pin_attempts.failed_count
        ELSE LEAST(customer_pin_attempts.failed_count+1,${limit}::int)
      END,
      window_started_at=CASE
        WHEN customer_pin_attempts.window_started_at < NOW()-INTERVAL '10 minutes' THEN NOW()
        ELSE customer_pin_attempts.window_started_at
      END,
      locked_until=CASE
        WHEN customer_pin_attempts.window_started_at < NOW()-INTERVAL '10 minutes' THEN NULL
        WHEN customer_pin_attempts.locked_until>NOW() THEN customer_pin_attempts.locked_until
        WHEN customer_pin_attempts.failed_count+1 >= ${limit}::int
          THEN NOW()+make_interval(secs => ${LOCK_SECONDS}::int)
        ELSE NULL
      END,
      updated_at=NOW()
    RETURNING failed_count,locked_until
  `;
  const row = rows[0];
  if (row?.locked_until && new Date(row.locked_until).getTime() > Date.now()) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((new Date(row.locked_until).getTime()-Date.now())/1000))
    };
  }
  if (Number(row?.failed_count || 0) >= limit) {
    return { allowed: false, retryAfterSeconds: LOCK_SECONDS };
  }
  return { allowed: true };
}

async function releaseCustomerPinAttempt(sql, attemptKey, limit) {
  const rows = await sql`
    UPDATE customer_pin_attempts
    SET failed_count=GREATEST(failed_count-1,0),
        locked_until=CASE WHEN failed_count-1 < ${limit}::int THEN NULL ELSE locked_until END,
        updated_at=NOW()
    WHERE attempt_key=${attemptKey}
    RETURNING failed_count
  `;
  if (Number(rows[0]?.failed_count || 0) === 0) {
    await sql`DELETE FROM customer_pin_attempts WHERE attempt_key=${attemptKey} AND failed_count=0`;
  }
}

export async function reserveCustomerPinRequest(sql, ip, normalizedPhone) {
  const ipKey = await customerPinIpAttemptKey(ip);
  const phoneKey = await customerPinPhoneAttemptKey(normalizedPhone);
  const ipRate = await reserveCustomerPinAttempt(sql, ipKey, 20);
  if (!ipRate.allowed) return ipRate;

  const phoneRate = await reserveCustomerPinAttempt(sql, phoneKey, FAILED_LIMIT);
  if (!phoneRate.allowed) {
    await releaseCustomerPinAttempt(sql, ipKey, 20);
    return phoneRate;
  }

  return { allowed: true, ipKey, phoneKey };
}

export async function releaseCustomerPinRequest(sql, reservation) {
  if (!reservation?.ipKey || !reservation?.phoneKey) return;
  // A successful PIN proves control of the account, so reset that phone's failed attempts.
  await sql`DELETE FROM customer_pin_attempts WHERE attempt_key=${reservation.phoneKey}`;
  // Do not clear the shared IP budget: release only this successful request's reservation.
  await releaseCustomerPinAttempt(sql, reservation.ipKey, 20);
}
