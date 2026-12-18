const COOKIE_NAME = "nafaes_staff_sid";
const PBKDF2_ITERATIONS = 100000;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_SECONDS = 300; // 5 minutes

function toHex(buffer) {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function fromHex(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16);
  }
  return bytes;
}

function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function isValidPinFormat(pin) {
  return /^\d{4,8}$/.test(String(pin || ""));
}

export async function hashPin(pin, saltHex = null) {
  const salt = saltHex ? fromHex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(String(pin)),
    { name: "PBKDF2" },
    false,
    ["deriveBits"]
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    keyMaterial,
    256
  );
  return {
    saltHex: toHex(salt),
    hashHex: toHex(derivedBits),
  };
}

export async function verifyPinHash(pin, saltHex, expectedHashHex) {
  if (!saltHex || !expectedHashHex) return false;
  const { hashHex } = await hashPin(pin, saltHex);
  return constantTimeEqual(hashHex, expectedHashHex);
}

export async function sha256Hex(value) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(String(value))
  );
  return toHex(digest);
}

export function getClientIp(request) {
  return (
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

export function parseSessionCookie(request) {
  const cookieHeader = request.headers.get("Cookie") || "";
  const parts = cookieHeader.split(";").map((p) => p.trim());
  for (const part of parts) {
    if (part.startsWith(`${COOKIE_NAME}=`)) {
      return part.slice(COOKIE_NAME.length + 1);
    }
  }
  return null;
}

export function buildSessionCookie(token, maxAgeSeconds, { secure = true } = {}) {
  const secFlag = secure ? " Secure;" : "";
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly;${secFlag} SameSite=Strict; Max-Age=${maxAgeSeconds}`;
}

export function buildClearSessionCookie({ secure = true } = {}) {
  const secFlag = secure ? " Secure;" : "";
  return `${COOKIE_NAME}=; Path=/; HttpOnly;${secFlag} SameSite=Strict; Max-Age=0`;
}

function normalizeTtl(val, fallback = 900) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.max(60, Math.min(86400, Math.floor(n)));
}

export async function getSecurityConfig(sql, env) {
  const rows = await sql`
    SELECT pin_enabled, pin_hash, pin_salt, session_ttl_seconds
    FROM staff_security_config
    WHERE id = 1
  `;

  let config = rows[0];
  if (!config) {
    const defaultTtl = normalizeTtl(env.SESSION_TTL_SECONDS, 900);
    const inserted = await sql`
      INSERT INTO staff_security_config (id, pin_enabled, session_ttl_seconds)
      VALUES (1, TRUE, ${defaultTtl})
      ON CONFLICT (id) DO UPDATE SET id = 1
      RETURNING pin_enabled, pin_hash, pin_salt, session_ttl_seconds
    `;
    config = inserted[0];
  }

  // Optional one-time bootstrap from secret if DB has no PIN yet
  if (!config.pin_hash && env.INITIAL_STAFF_PIN && isValidPinFormat(env.INITIAL_STAFF_PIN)) {
    const { saltHex, hashHex } = await hashPin(env.INITIAL_STAFF_PIN);
    const updated = await sql`
      UPDATE staff_security_config
      SET pin_hash = ${hashHex}, pin_salt = ${saltHex}, updated_at = NOW()
      WHERE id = 1
      RETURNING pin_enabled, pin_hash, pin_salt, session_ttl_seconds
    `;
    config = updated[0];
  }

  return {
    // PIN enforcement is mandatory for all staff money operations. A legacy DB flag
    // must never silently turn the cashier API into a public endpoint.
    pinEnabled: true,
    pinConfigured: Boolean(config.pin_hash && config.pin_salt),
    pinHash: config.pin_hash,
    pinSalt: config.pin_salt,
    sessionTtlSeconds: normalizeTtl(config.session_ttl_seconds, normalizeTtl(env.SESSION_TTL_SECONDS, 900)),
  };
}

// Counts the attempt BEFORE the secret is checked, in one atomic statement, so
// parallel requests cannot all pass a stale "not locked yet" read.
export async function reserveAttempt(sql, ipKey) {
  const rows = await sql`
    INSERT INTO staff_pin_attempts AS a (ip_key, failed_count, locked_until, updated_at)
    VALUES (${ipKey}, 1, NULL, NOW())
    ON CONFLICT (ip_key) DO UPDATE SET
      failed_count = CASE WHEN a.locked_until <= NOW() THEN 1
                          ELSE LEAST(a.failed_count + 1, ${MAX_FAILED_ATTEMPTS + 1}::int) END,
      locked_until = CASE WHEN a.locked_until <= NOW() THEN NULL
                          WHEN a.locked_until IS NOT NULL THEN a.locked_until
                          WHEN a.failed_count >= ${MAX_FAILED_ATTEMPTS}::int
                            THEN NOW() + make_interval(secs => ${LOCKOUT_SECONDS}::int)
                          ELSE NULL END,
      updated_at = NOW()
    RETURNING failed_count, locked_until
  `;
  const { failed_count: attempt, locked_until: lockedUntil } = rows[0];
  const lockedMs = lockedUntil ? new Date(lockedUntil).getTime() - Date.now() : 0;
  if (lockedMs > 0 || attempt > MAX_FAILED_ATTEMPTS) {
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(lockedMs / 1000)) };
  }
  return { allowed: true, attempt };
}

// Call only after a reserved attempt turned out to be wrong.
export async function recordFailedAttempt(sql, ipKey, attempt) {
  const locked = attempt >= MAX_FAILED_ATTEMPTS;
  if (locked) {
    await sql`
      UPDATE staff_pin_attempts
      SET locked_until = NOW() + make_interval(secs => ${LOCKOUT_SECONDS}::int), updated_at = NOW()
      WHERE ip_key = ${ipKey}
    `;
  }
  return {
    remainingAttempts: Math.max(0, MAX_FAILED_ATTEMPTS - attempt),
    locked,
    lockoutSeconds: locked ? LOCKOUT_SECONDS : 0,
  };
}

export async function clearFailedAttempts(sql, ipKey) {
  await sql`DELETE FROM staff_pin_attempts WHERE ip_key = ${ipKey}`;
}

export async function createStaffSession(sql, ttlSeconds) {
  const rawBytes = crypto.getRandomValues(new Uint8Array(32));
  const token = toHex(rawBytes);
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();

  await sql`DELETE FROM staff_sessions WHERE expires_at <= NOW()`;
  await sql`
    INSERT INTO staff_sessions (token_hash, created_at, last_activity_at, expires_at)
    VALUES (${tokenHash}, NOW(), NOW(), ${expiresAt})
  `;

  return { token, expiresAt };
}

export async function destroyStaffSession(sql, request) {
  const token = parseSessionCookie(request);
  if (!token) return;
  const tokenHash = await sha256Hex(token);
  await sql`DELETE FROM staff_sessions WHERE token_hash = ${tokenHash}`;
}

export async function destroyAllStaffSessions(sql) {
  await sql`DELETE FROM staff_sessions`;
}

export async function validateStaffRequest(request, sql, env) {
  const config = await getSecurityConfig(sql, env);

  if (!config.pinEnabled) {
    return {
      authorized: true,
      pinEnabled: false,
      pinConfigured: config.pinConfigured,
      ttlSeconds: config.sessionTtlSeconds,
      reason: "disabled",
    };
  }

  const token = parseSessionCookie(request);
  if (!token) {
    return {
      authorized: false,
      pinEnabled: true,
      pinConfigured: config.pinConfigured,
      ttlSeconds: config.sessionTtlSeconds,
      reason: "missing_session",
    };
  }

  const tokenHash = await sha256Hex(token);
  const rows = await sql`
    SELECT token_hash, last_activity_at, expires_at
    FROM staff_sessions
    WHERE token_hash = ${tokenHash}
  `;

  if (rows.length === 0) {
    return {
      authorized: false,
      pinEnabled: true,
      pinConfigured: config.pinConfigured,
      ttlSeconds: config.sessionTtlSeconds,
      reason: "invalid_session",
    };
  }

  const session = rows[0];
  const nowMs = Date.now();
  const expiresMs = new Date(session.expires_at).getTime();
  const lastActivityMs = new Date(session.last_activity_at).getTime();
  const inactiveSeconds = (nowMs - lastActivityMs) / 1000;

  if (expiresMs <= nowMs || inactiveSeconds > config.sessionTtlSeconds) {
    await sql`DELETE FROM staff_sessions WHERE token_hash = ${tokenHash}`;
    return {
      authorized: false,
      pinEnabled: true,
      pinConfigured: config.pinConfigured,
      ttlSeconds: config.sessionTtlSeconds,
      reason: "expired_session",
    };
  }

  // Refresh sliding inactivity window
  const newExpiresAt = new Date(nowMs + config.sessionTtlSeconds * 1000).toISOString();
  await sql`
    UPDATE staff_sessions
    SET last_activity_at = NOW(), expires_at = ${newExpiresAt}
    WHERE token_hash = ${tokenHash}
  `;

  return {
    authorized: true,
    pinEnabled: true,
    pinConfigured: config.pinConfigured,
    ttlSeconds: config.sessionTtlSeconds,
    refreshedToken: token,
    reason: "valid",
  };
}

export async function verifyAdminSecret(request, body, env) {
  if (!env.ADMIN_SECRET) {
    return { ok: false, status: 503, error: "ADMIN_SECRET غير مضبوط في إعدادات الخادم." };
  }
  const provided =
    request.headers.get("X-Admin-Secret") ||
    (body && typeof body.admin_secret === "string" ? body.admin_secret : "");
  if (!provided) {
    return { ok: false, status: 403, error: "كلمة مرور المدير غير صحيحة." };
  }
  const [providedDigest, expectedDigest] = await Promise.all([
    sha256Hex(provided),
    sha256Hex(env.ADMIN_SECRET),
  ]);
  if (!constantTimeEqual(providedDigest, expectedDigest)) {
    return { ok: false, status: 403, error: "كلمة مرور المدير غير صحيحة." };
  }
  return { ok: true };
}