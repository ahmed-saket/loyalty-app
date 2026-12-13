export function generateQrToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `nfq_${hex}`;
}

export function formatMembershipNumber(id) {
  return `ND-${String(Number(id) || 0).padStart(6, "0")}`;
}

export function isValidEmail(email) {
  if (!email) return true;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export function isValidDob(dob) {
  if (!dob) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return false;
  const parsed = new Date(`${dob}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  const now = new Date();
  return parsed <= now && parsed.getUTCFullYear() >= 1900;
}

export async function checkAndIncrementRegRateLimit(sql, ipKey) {
  const windowMs = 10 * 60 * 1000; // 10 minutes
  const maxPerWindow = 12;
  const lockMs = 15 * 60 * 1000; // 15 minutes
  const now = Date.now();

  const rows = await sql`
    SELECT window_count, window_started_at, blocked_until
    FROM registration_rate_limits
    WHERE ip_key = ${ipKey}
  `;

  if (rows.length > 0) {
    const r = rows[0];
    if (r.blocked_until && new Date(r.blocked_until).getTime() > now) {
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil((new Date(r.blocked_until).getTime() - now) / 1000),
      };
    }

    const startedMs = new Date(r.window_started_at).getTime();
    if (now - startedMs <= windowMs) {
      const nextCount = Number(r.window_count || 0) + 1;
      if (nextCount > maxPerWindow) {
        const blockedUntil = new Date(now + lockMs).toISOString();
        await sql`
          UPDATE registration_rate_limits
          SET window_count = ${nextCount}, blocked_until = ${blockedUntil}
          WHERE ip_key = ${ipKey}
        `;
        return { allowed: false, retryAfterSeconds: Math.ceil(lockMs / 1000) };
      }
      await sql`
        UPDATE registration_rate_limits
        SET window_count = ${nextCount}
        WHERE ip_key = ${ipKey}
      `;
      return { allowed: true, retryAfterSeconds: 0 };
    }
  }

  await sql`
    INSERT INTO registration_rate_limits (ip_key, window_count, window_started_at, blocked_until)
    VALUES (${ipKey}, 1, NOW(), NULL)
    ON CONFLICT (ip_key) DO UPDATE SET
      window_count = 1,
      window_started_at = NOW(),
      blocked_until = NULL
  `;
  return { allowed: true, retryAfterSeconds: 0 };
}

export async function ensureCustomerQr(sql, customerId, actorRole = "SYSTEM") {
  const rows = await sql`
    SELECT id, qr_token, qr_status, qr_created_at, qr_revoked_at
    FROM customers
    WHERE id = ${customerId}
  `;
  if (rows.length === 0) return null;
  if (rows[0].qr_token) {
    return rows[0];
  }

  const token = generateQrToken();
  const updated = await sql`
    UPDATE customers
    SET qr_token = ${token},
        qr_status = 'ACTIVE',
        qr_created_at = COALESCE(qr_created_at, NOW()),
        qr_revoked_at = NULL
    WHERE id = ${customerId}
    RETURNING id, qr_token, qr_status, qr_created_at, qr_revoked_at
  `;

  await sql`
    INSERT INTO customer_qr_history (customer_id, qr_token, action, actor_role)
    VALUES (${customerId}, ${token}, 'CREATED', ${actorRole})
  `;
  return updated[0];
}