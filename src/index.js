import { neon } from "@neondatabase/serverless";
import { renderCustomerPage, renderStaffPage } from "./ui.js";

function normalizePhone(raw = "") {
  return String(raw).replace(/[^\d+]/g, "").trim();
}

function computeTier(points) {
  if (points >= 1000) return { tier: "ذهبي", nextTier: null, min: 1000, max: 1000 };
  if (points >= 300) return { tier: "فضي", nextTier: "ذهبي", min: 300, max: 1000 };
  return { tier: "برونزي", nextTier: "فضي", min: 0, max: 300 };
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function htmlResponse(html, status = 200) {
  return new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8" },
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

    // API: Staff earn points
    if (request.method === "POST" && pathname === "/api/staff/earn") {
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

      return jsonResponse({
        customer: { ...updated[0], ...tierInfo },
        earned_points: earnedPoints,
      });
    }

    // API: Staff redeem points
    if (request.method === "POST" && pathname === "/api/staff/redeem") {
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

      return jsonResponse({
        customer: { ...updated[0], ...tierInfo },
        redeemed_points: pointsToRedeem,
        discount_lyd: discountLyd,
      });
    }

    return jsonResponse({ error: "Not found" }, 404);
  },
};