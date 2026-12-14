import { computeTier } from "./loyalty.js";

function toAsciiDigits(raw = "") {
  return String(raw)
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function normalizePhone(raw = "") {
  const ascii = toAsciiDigits(raw).trim();
  const hasPlus = ascii.startsWith("+");
  const digits = ascii.replace(/\D/g, "");
  if (!digits) return "";

  if (digits.startsWith("00218") && digits.length >= 14) {
    return "0" + digits.slice(5);
  }
  if (digits.startsWith("218") && digits.length >= 12) {
    return "0" + digits.slice(3);
  }
  if (/^9\d{8}$/.test(digits)) {
    return "0" + digits;
  }
  if (/^0[29]\d{8}$/.test(digits)) {
    return digits;
  }
  return hasPlus ? `+${digits}` : digits;
}

export function phoneCandidates(raw = "") {
  const ascii = toAsciiDigits(raw).trim();
  const stripped = ascii.replace(/[^\d+]/g, "");
  const norm = normalizePhone(raw);
  const digits = norm.replace(/\D/g, "");
  const set = new Set();
  if (norm) set.add(norm);
  if (stripped) set.add(stripped);
  if (digits) set.add(digits);
  if (/^0[29]\d{8}$/.test(digits)) {
    set.add(`+218${digits.slice(1)}`);
    set.add(`218${digits.slice(1)}`);
    set.add(`00218${digits.slice(1)}`);
  }
  return Array.from(set).filter(Boolean);
}

export function isValidPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15;
}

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

export function parseMembershipId(raw = "") {
  const match = /^ND-0*(\d+)$/i.exec(String(raw).trim());
  return match ? Number(match[1]) : null;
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

export function serializeCustomer(row, { scope = "staff" } = {}) {
  const tierInfo = computeTier(row.points);
  const base = {
    membership_number: formatMembershipNumber(row.id),
    full_name: row.full_name,
    points: row.points,
    total_spent_lyd: row.total_spent_lyd,
    tier: row.tier || tierInfo.tier,
    qr_token: row.qr_token,
    qr_status: row.qr_status || "ACTIVE",
    ...tierInfo,
  };
  if (scope === "staff" || scope === "admin") {
    base.phone = row.phone;
  }
  if (scope === "admin") {
    base.email = row.email || null;
    base.date_of_birth = row.date_of_birth || null;
    base.qr_created_at = row.qr_created_at;
    base.qr_revoked_at = row.qr_revoked_at;
  }
  return base;
}

export async function ensureCustomerQr(sql, customerId, actorRole = "SYSTEM", txRunner = null) {
  const createOrRead = async (query) => {
    const rows = await query(
      `SELECT id, qr_token, qr_status, qr_created_at, qr_revoked_at
       FROM customers WHERE id = $1 FOR UPDATE`,
      [customerId]
    );
    if (rows.rows.length === 0) return null;
    if (rows.rows[0].qr_token) return rows.rows[0];

    const token = generateQrToken();
    const updated = await query(
      `UPDATE customers
       SET qr_token = $1, qr_status = 'ACTIVE',
           qr_created_at = COALESCE(qr_created_at, NOW()), qr_revoked_at = NULL
       WHERE id = $2 AND qr_token IS NULL
       RETURNING id, qr_token, qr_status, qr_created_at, qr_revoked_at`,
      [token, customerId]
    );
    if (updated.rows.length === 0) {
      const retry = await query(
        `SELECT id, qr_token, qr_status, qr_created_at, qr_revoked_at
         FROM customers WHERE id = $1`,
        [customerId]
      );
      return retry.rows[0] || null;
    }
    await query(
      `INSERT INTO customer_qr_history (customer_id, qr_token, action, actor_role)
       VALUES ($1, $2, 'CREATED', $3)`,
      [customerId, token, actorRole]
    );
    return updated.rows[0];
  };

  if (typeof txRunner === "function") return txRunner(createOrRead);

  // Compatibility fallback. All application write paths pass txRunner so QR state
  // and history are committed atomically.
  const rows = await sql`
    SELECT id, qr_token, qr_status, qr_created_at, qr_revoked_at
    FROM customers WHERE id = ${customerId}
  `;
  if (rows.length === 0 || rows[0].qr_token) return rows[0] || null;
  const token = generateQrToken();
  const updated = await sql`
    UPDATE customers
    SET qr_token = ${token}, qr_status = 'ACTIVE',
        qr_created_at = COALESCE(qr_created_at, NOW()), qr_revoked_at = NULL
    WHERE id = ${customerId} AND qr_token IS NULL
    RETURNING id, qr_token, qr_status, qr_created_at, qr_revoked_at
  `;
  if (updated.length === 0) {
    const retry = await sql`
      SELECT id, qr_token, qr_status, qr_created_at, qr_revoked_at
      FROM customers WHERE id = ${customerId}
    `;
    return retry[0] || null;
  }
  await sql`
    INSERT INTO customer_qr_history (customer_id, qr_token, action, actor_role)
    VALUES (${customerId}, ${token}, 'CREATED', ${actorRole})
  `;
  return updated[0];
}

export async function identifyCustomer(sql, { qrToken = "", query = "", phone = "" }) {
  const rawQuery = String(query || "").trim();
  const cleanToken = String(qrToken || (rawQuery.startsWith("nfq_") ? rawQuery : "")).trim();
  if (cleanToken) {
    const rows = await sql`SELECT * FROM customers WHERE qr_token = ${cleanToken}`;
    if (rows.length === 0) {
      return { ok: false, status: 404, error: "رمز QR غير معروف أو غير صحيح." };
    }
    if (rows[0].qr_status === "REVOKED") {
      return {
        ok: false,
        status: 403,
        error: "رمز QR هذا ملغى. يرجى مراجعة الإدارة لإعادة إصداره.",
        qr_status: "REVOKED",
      };
    }
    return { ok: true, customer: rows[0] };
  }

  const rawSearch = String(phone || rawQuery || "").trim();
  if (!rawSearch) {
    return { ok: false, status: 400, error: "يرجى مسح رمز QR أو إدخال رقم الهاتف أو العضوية أو الاسم." };
  }

  const memberId = parseMembershipId(rawSearch);
  if (memberId) {
    const byId = await sql`SELECT * FROM customers WHERE id = ${memberId}`;
    if (byId.length > 0) return { ok: true, customer: byId[0] };
  }

  const candidates = phoneCandidates(rawSearch);
  const normDigits = normalizePhone(rawSearch).replace(/\D/g, "");
  if (normDigits.length >= 6 && candidates.length > 0) {
    const byPhone = await sql`SELECT * FROM customers WHERE phone = ANY(${candidates}) ORDER BY id`;
    if (byPhone.length > 1) {
      return {
        ok: false,
        status: 409,
        error: "توجد سجلات متعددة تستخدم صيغاً متكافئة لرقم الهاتف. يرجى مراجعتها يدوياً قبل إجراء العملية.",
      };
    }
    if (byPhone.length === 1) return { ok: true, customer: byPhone[0] };
  }

  const byName = await sql`
    SELECT * FROM customers
    WHERE LOWER(full_name) LIKE ${"%" + rawSearch.toLowerCase() + "%"}
    ORDER BY id DESC
    LIMIT 2
  `;
  if (byName.length > 1) {
    return {
      ok: false,
      status: 409,
      error: "يوجد أكثر من عميل مطابق لهذا الاسم. يرجى البحث برقم الهاتف أو رقم العضوية.",
    };
  }
  if (byName.length === 1) return { ok: true, customer: byName[0] };

  return { ok: false, status: 404, error: "لم يتم العثور على عميل مطابق." };
}

export async function checkAndIncrementRegRateLimit(sql, ipKey) {
  const windowMs = 10 * 60 * 1000;
  const maxPerWindow = 12;
  const lockMs = 15 * 60 * 1000;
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