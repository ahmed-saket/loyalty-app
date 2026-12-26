import { STORE_CONTACT_PHONE, STORE_ADDRESS } from "./store.js";
import { sha256Hex } from "./auth.js";
import { toXlsx } from "./export-formats.js";
import { normalizePhone } from "./qr.js";
import { renderManagerPage } from "./manager-page.js";
import { TIER_NAMES, TIER_THRESHOLDS, VALID_TIERS } from "./domain/policies/tier-policy.js";

const TIER_ORDER_SQL = "CASE tier " +
  TIER_THRESHOLDS.map((entry, idx) => `WHEN '${entry.name}' THEN ${idx + 1}`).join(" ") +
  ` ELSE ${TIER_THRESHOLDS.length + 1} END`;
const EXPECTED_TIER_SQL = "CASE " +
  [...TIER_THRESHOLDS].reverse().slice(0, -1).map((entry) => `WHEN expected_points>=${entry.min} THEN '${entry.name}'`).join(" ") +
  ` ELSE '${TIER_THRESHOLDS[0].name}' END`;

const COOKIE = "nafaes_mgr_sid";
const TTL = 1800;
const MAX_EXPORT_ROWS = 5000;
const cookie = (value, age, secure) =>
  `${COOKIE}=${value}; Path=/; HttpOnly;${secure ? " Secure;" : ""} SameSite=Strict; Max-Age=${age}`;
const readToken = (request) =>
  (request.headers.get("Cookie") || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})`))?.[1];

const PERIOD = `t.created_at >= ($1::date::timestamp AT TIME ZONE $3)
  AND t.created_at < (($2::date + 1)::timestamp AT TIME ZONE $3)`;

const OVERVIEW = `WITH period_transactions AS (
  SELECT t.*, original.tx_type AS original_type
  FROM transactions t
  LEFT JOIN transactions original ON original.id = t.reference_tx_id
  WHERE t.created_at >= ($1::date::timestamp AT TIME ZONE $3)
    AND t.created_at < (($2::date + 1)::timestamp AT TIME ZONE $3)
), activity AS (
  SELECT
    COALESCE(SUM(amount_lyd) FILTER (WHERE tx_type='EARN' AND amount_lyd>0),0) AS eligible_purchase_value,
    COALESCE(SUM(amount_lyd) FILTER (WHERE tx_type='REFUND' AND original_type='EARN' AND amount_lyd>0),0) AS eligible_purchase_refunds,
    COUNT(*) FILTER (WHERE tx_type='EARN' AND amount_lyd>0) AS purchase_count,
    COUNT(*) FILTER (WHERE tx_type='REFUND' AND original_type='EARN' AND amount_lyd>0) AS purchase_refund_count,
    COALESCE(SUM(amount_lyd) FILTER (WHERE tx_type='REDEEM'),0) AS gross_redemption_value,
    COALESCE(SUM(amount_lyd) FILTER (WHERE tx_type='REFUND' AND original_type='REDEEM'),0) AS reversed_redemption_value,
    COALESCE(SUM(points_delta) FILTER (WHERE tx_type='EARN'),0) AS points_earned,
    COALESCE(SUM(points_delta) FILTER (WHERE tx_type='BONUS'),0) AS registration_bonus_points,
    COALESCE(-SUM(points_delta) FILTER (WHERE tx_type='REDEEM'),0) AS points_redeemed,
    COALESCE(SUM(points_delta) FILTER (WHERE tx_type='REFUND' AND original_type='REDEEM'),0) AS points_restored,
    COALESCE(-SUM(points_delta) FILTER (WHERE tx_type='REFUND' AND original_type='EARN'),0) AS points_earned_reversed,
    COALESCE(SUM(points_delta),0) AS net_points_movement,
    COUNT(DISTINCT customer_id) FILTER (WHERE tx_type='EARN' AND amount_lyd>0) AS buyers
  FROM period_transactions
), sales AS (
  SELECT
    COALESCE(SUM(i.amount_collected_lyd),0) AS gross_amount_collected,
    COALESCE((SELECT SUM(r.collected_refunded_lyd)
      FROM invoice_refunds r JOIN sales_invoices ri ON ri.id=r.invoice_id
      WHERE ri.status='REFUNDED'
        AND r.created_at >= ($1::date::timestamp AT TIME ZONE $3)
        AND r.created_at < (($2::date + 1)::timestamp AT TIME ZONE $3)),0) AS amount_collected_refunded
  FROM sales_invoices i
  WHERE i.status IN ('COMPLETED','REFUNDED')
    AND i.created_at >= ($1::date::timestamp AT TIME ZONE $3)
    AND i.created_at < (($2::date + 1)::timestamp AT TIME ZONE $3)
), voucher_activity AS (
  SELECT
    COUNT(*) FILTER (WHERE event_type='ISSUED') AS vouchers_issued,
    COALESCE(SUM(amount_lyd) FILTER (WHERE event_type='ISSUED'),0) AS voucher_face_value_issued,
    COALESCE(SUM(amount_lyd) FILTER (WHERE event_type='APPLIED'),0) AS voucher_value_applied,
    COALESCE(SUM(amount_lyd) FILTER (WHERE event_type='REFUNDED'),0) AS voucher_value_restored
  FROM voucher_events
  WHERE created_at >= ($1::date::timestamp AT TIME ZONE $3)
    AND created_at < (($2::date + 1)::timestamp AT TIME ZONE $3)
)
SELECT activity.*,
  eligible_purchase_value - eligible_purchase_refunds AS net_eligible_purchase_value,
  COALESCE(eligible_purchase_value / NULLIF(purchase_count,0),0) AS average_eligible_purchase_value,
  gross_redemption_value - reversed_redemption_value AS net_redemption_value,
  sales.gross_amount_collected,
  sales.amount_collected_refunded,
  sales.gross_amount_collected - sales.amount_collected_refunded AS actual_net_sales,
  voucher_activity.vouchers_issued,
  voucher_activity.voucher_face_value_issued,
  voucher_activity.voucher_value_applied,
  voucher_activity.voucher_value_restored,
  (SELECT COUNT(*) FROM (
    SELECT customer_id FROM period_transactions
    WHERE tx_type='EARN' AND amount_lyd>0 GROUP BY customer_id HAVING COUNT(*) >= 2
  ) repeat_customers) AS repeat_customers,
  (SELECT COUNT(*) FROM customers) AS customers,
  (SELECT COUNT(*) FROM customers c
    WHERE c.created_at >= ($1::date::timestamp AT TIME ZONE $3)
      AND c.created_at < (($2::date + 1)::timestamp AT TIME ZONE $3)) AS new_customers,
  (SELECT COALESCE(SUM(points),0) FROM customers) AS points_held,
  (SELECT COALESCE(AVG(total_spent_lyd),0) FROM customers) AS avg_lifetime,
  (SELECT COUNT(*) FROM customers WHERE tier='${TIER_NAMES.BRONZE}') AS bronze,
  (SELECT COUNT(*) FROM customers WHERE tier='${TIER_NAMES.SILVER}') AS silver,
  (SELECT COUNT(*) FROM customers WHERE tier='${TIER_NAMES.GOLD}') AS gold
FROM activity CROSS JOIN sales CROSS JOIN voucher_activity`;

const ANALYTICS = `
WITH days AS (
  SELECT generate_series($1::date,$2::date,INTERVAL '1 day')::date AS day
), tx AS (
  SELECT
    (t.created_at AT TIME ZONE $3)::date AS day,
    COALESCE(SUM(t.amount_lyd) FILTER (WHERE t.tx_type='EARN' AND t.amount_lyd>0),0) AS eligible_purchases,
    COALESCE(SUM(t.amount_lyd) FILTER (WHERE t.tx_type='REFUND' AND original.tx_type='EARN' AND t.amount_lyd>0),0) AS eligible_purchase_refunds,
    COALESCE(SUM(t.amount_lyd) FILTER (WHERE t.tx_type='REDEEM'),0) AS redemptions,
    COALESCE(SUM(t.amount_lyd) FILTER (WHERE t.tx_type='REFUND' AND original.tx_type='REDEEM'),0) AS redemption_refunds,
    COALESCE(SUM(t.points_delta) FILTER (WHERE t.tx_type='EARN'),0) AS points_earned,
    COALESCE(SUM(t.points_delta) FILTER (WHERE t.tx_type='BONUS'),0) AS registration_bonus_points,
    COALESCE(-SUM(t.points_delta) FILTER (WHERE t.tx_type='REDEEM'),0) AS points_redeemed,
    COALESCE(-SUM(t.points_delta) FILTER (WHERE t.tx_type='REFUND' AND original.tx_type='EARN'),0) AS points_reversed,
    COALESCE(SUM(t.points_delta) FILTER (WHERE t.tx_type='REFUND' AND original.tx_type='REDEEM'),0) AS points_restored
  FROM transactions t
  LEFT JOIN transactions original ON original.id=t.reference_tx_id
  WHERE t.created_at >= ($1::date::timestamp AT TIME ZONE $3)
    AND t.created_at < (($2::date + 1)::timestamp AT TIME ZONE $3)
  GROUP BY (t.created_at AT TIME ZONE $3)::date
), registrations AS (
  SELECT (created_at AT TIME ZONE $3)::date AS day, COUNT(*) AS new_customers
  FROM customers
  WHERE created_at >= ($1::date::timestamp AT TIME ZONE $3)
    AND created_at < (($2::date + 1)::timestamp AT TIME ZONE $3)
  GROUP BY (created_at AT TIME ZONE $3)::date
), cash_sales AS (
  SELECT (created_at AT TIME ZONE $3)::date AS day,
    COALESCE(SUM(amount_collected_lyd),0) AS amount_collected
  FROM sales_invoices
  WHERE status IN ('COMPLETED','REFUNDED')
    AND created_at >= ($1::date::timestamp AT TIME ZONE $3)
    AND created_at < (($2::date + 1)::timestamp AT TIME ZONE $3)
  GROUP BY (created_at AT TIME ZONE $3)::date
), cash_refunds AS (
  SELECT (r.created_at AT TIME ZONE $3)::date AS day,
    COALESCE(SUM(r.collected_refunded_lyd),0) AS amount_collected_refunded
  FROM invoice_refunds r
  JOIN sales_invoices i ON i.id=r.invoice_id
  WHERE i.status='REFUNDED'
    AND r.created_at >= ($1::date::timestamp AT TIME ZONE $3)
    AND r.created_at < (($2::date + 1)::timestamp AT TIME ZONE $3)
  GROUP BY (r.created_at AT TIME ZONE $3)::date
)
SELECT days.day::text AS day,
  COALESCE(tx.eligible_purchases,0) AS purchases,
  COALESCE(tx.eligible_purchase_refunds,0) AS eligible_purchase_refunds,
  COALESCE(tx.eligible_purchases,0)-COALESCE(tx.eligible_purchase_refunds,0) AS net_eligible_purchase_value,
  COALESCE(cash_sales.amount_collected,0) AS amount_collected,
  COALESCE(cash_refunds.amount_collected_refunded,0) AS amount_collected_refunded,
  COALESCE(cash_sales.amount_collected,0)-COALESCE(cash_refunds.amount_collected_refunded,0) AS actual_net_sales,
  COALESCE(tx.redemptions,0) AS redemptions,
  COALESCE(tx.redemption_refunds,0) AS redemption_refunds,
  COALESCE(tx.points_earned,0) AS points_earned,
  COALESCE(tx.registration_bonus_points,0) AS registration_bonus_points,
  COALESCE(tx.points_redeemed,0) AS points_redeemed,
  COALESCE(tx.points_reversed,0) AS points_reversed,
  COALESCE(tx.points_restored,0) AS points_restored,
  COALESCE(registrations.new_customers,0) AS new_customers
FROM days
LEFT JOIN tx USING(day)
LEFT JOIN registrations USING(day)
LEFT JOIN cash_sales USING(day)
LEFT JOIN cash_refunds USING(day)
ORDER BY days.day`;

const FIELDS = `c.id, c.full_name, c.phone, c.email, c.date_of_birth, c.created_at, c.tier, c.points, c.total_spent_lyd, c.qr_status`;
const SORTS = { created: "c.created_at", spent: "c.total_spent_lyd", points: "c.points", activity: "last_activity" };
const CUSTOMER_TIERS = VALID_TIERS;
const TRANSACTION_TYPES = new Set(["EARN", "REDEEM", "BONUS", "REFUND"]);

function getBusinessTimeZone(value) {
  const candidate = String(value || "Africa/Tripoli").trim();
  try {
    new Intl.DateTimeFormat("en", { timeZone: candidate }).format(0);
    return candidate;
  } catch {
    return "Africa/Tripoli";
  }
}

function isValidDate(value) {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value || "")) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function getDateRange(query, required = true) {
  const from = query.get("from");
  const to = query.get("to");
  if (!from && !to && !required) return null;
  if (!isValidDate(from) || !isValidDate(to) || from > to) {
    return { error: "فترة غير صالحة." };
  }
  const dayCount = (Date.parse(to + "T00:00:00.000Z") - Date.parse(from + "T00:00:00.000Z")) / 86400000 + 1;
  if (dayCount > 366) return { error: "لا يمكن أن تتجاوز فترة التقرير 366 يوماً في الطلب الواحد." };
  return { from, to };
}

function getPage(query, defaultSize = 25, sizes = [10, 25, 50]) {
  const requestedPage = Number(query.get("page"));
  const requestedSize = Number(query.get("size"));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0
    ? Math.min(100000, requestedPage) : 1;
  const size = sizes.includes(requestedSize) ? requestedSize : defaultSize;
  return { page, size, offset: (page - 1) * size };
}

function escapeSearch(value) {
  return String(value || "").trim().replace(/[\\%_]/g, "\\$&") || null;
}

function positiveId(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const number = /^[0-9]+$/.test(String(value).trim()) ? Number(value) : NaN;
  return Number.isSafeInteger(number) && number > 0 ? number : NaN;
}

function transactionFilters(query, timeZone) {
  const from = query.get("from") || null;
  const to = query.get("to") || null;
  let range = null;
  if (from && to) {
    range = getDateRange(query, false);
    if (range?.error) return range;
  } else if (from || to) {
    if ((from && !isValidDate(from)) || (to && !isValidDate(to))) {
      return { error: "فترة غير صالحة." };
    }
    range = { from, to };
  }
  const type = query.get("type") || null;
  if (type && !TRANSACTION_TYPES.has(type)) return { error: "نوع العملية غير صالح." };

  const customerId = positiveId(query.get("customer_id"));
  const transactionId = positiveId(query.get("transaction_id"));
  const originalId = positiveId(query.get("original_transaction_id"));
  if ([customerId, transactionId, originalId].some((id) => Number.isNaN(id))) {
    return { error: "رقم العميل أو العملية غير صالح." };
  }

  const values = [timeZone];
  const clauses = ["$1::text IS NOT NULL"];
  const bind = (value) => { values.push(value); return "$" + values.length; };
  if (range?.from) {
    const fromParam = bind(range.from);
    clauses.push("t.created_at >= (" + fromParam + "::date::timestamp AT TIME ZONE $1)");
  }
  if (range?.to) {
    const toParam = bind(range.to);
    clauses.push("t.created_at < ((" + toParam + "::date + 1)::timestamp AT TIME ZONE $1)");
  }
  if (type) clauses.push("t.tx_type = " + bind(type));
  const search = escapeSearch(query.get("search"));
  if (search) {
    const p = bind(search);
    clauses.push("(c.full_name ILIKE '%' || " + p + " || '%' OR c.phone ILIKE '%' || " + p + " || '%')");
  }
  if (customerId) clauses.push("t.customer_id = " + bind(customerId));
  if (transactionId) clauses.push("t.id = " + bind(transactionId));
  if (originalId) clauses.push("t.reference_tx_id = " + bind(originalId));
  return { values, where: clauses.length ? clauses.join(" AND ") : "TRUE", range, type, search, customerId, transactionId, originalId };
}

function safeReportValue(value) {
  if (value === null || value === undefined || value === "") return 0;
  const n = Number(value);
  return Number.isFinite(n) ? value : 0;
}

const OVERVIEW_KEYS = [
  "eligible_purchase_value", "eligible_purchase_refunds", "net_eligible_purchase_value",
  "purchase_count", "purchase_refund_count", "average_eligible_purchase_value",
  "gross_redemption_value", "reversed_redemption_value", "net_redemption_value",
  "points_earned", "registration_bonus_points", "points_redeemed", "points_restored",
  "points_earned_reversed", "net_points_movement", "buyers", "repeat_customers",
  "gross_amount_collected", "amount_collected_refunded", "actual_net_sales",
  "vouchers_issued", "voucher_face_value_issued", "voucher_value_applied", "voucher_value_restored",
  "customers", "new_customers", "points_held", "avg_lifetime", "bronze", "silver", "gold",
];

const ANALYTICS_NUMERIC_KEYS = [
  "purchases", "eligible_purchase_refunds", "net_eligible_purchase_value",
  "amount_collected", "amount_collected_refunded", "actual_net_sales",
  "redemptions", "redemption_refunds", "points_earned", "registration_bonus_points",
  "points_redeemed", "points_reversed", "points_restored", "new_customers",
];

export function normalizeOverviewRow(row = {}) {
  const out = {};
  for (const key of OVERVIEW_KEYS) out[key] = safeReportValue(row[key]);
  return out;
}

export function normalizeAnalyticsRow(row = {}) {
  const out = { day: String(row.day ?? "") };
  for (const key of ANALYTICS_NUMERIC_KEYS) out[key] = safeReportValue(row[key]);
  return out;
}

async function queryTransactions(sql, query, timeZone, page, size) {
  const filter = transactionFilters(query, timeZone);
  if (filter.error) return filter;
  const totals = await sql(
    `SELECT COUNT(*)::bigint AS total,
      COALESCE(SUM(t.amount_lyd) FILTER (WHERE t.tx_type='EARN' AND t.amount_lyd>0),0) AS eligible_purchases,
      COALESCE(SUM(t.amount_lyd) FILTER (WHERE t.tx_type='REFUND' AND original.tx_type='EARN' AND t.amount_lyd>0),0) AS eligible_purchase_refunds,
      COALESCE(SUM(t.amount_lyd) FILTER (WHERE t.tx_type='REDEEM'),0) AS redemptions,
      COALESCE(SUM(t.amount_lyd) FILTER (WHERE t.tx_type='REFUND' AND original.tx_type='REDEEM'),0) AS reversed_redemptions
    FROM transactions t
    JOIN customers c ON c.id=t.customer_id
    LEFT JOIN transactions original ON original.id=t.reference_tx_id
    WHERE ${filter.where}`,
    filter.values
  );
  const rows = await sql(
    `SELECT t.id,t.created_at,c.full_name AS customer_name,t.customer_id,t.tx_type,
      t.amount_lyd,t.points_delta,t.operation_id,t.reference_tx_id,t.note,
      original.tx_type AS original_tx_type
    FROM transactions t
    JOIN customers c ON c.id=t.customer_id
    LEFT JOIN transactions original ON original.id=t.reference_tx_id
    WHERE ${filter.where}
    ORDER BY t.created_at DESC,t.id DESC
    LIMIT $${filter.values.length + 1} OFFSET $${filter.values.length + 2}`,
    [...filter.values, size, (page - 1) * size]
  );
  return {
    rows,
    total: Number(totals[0]?.total || 0),
    page,
    size,
    totals: {
      eligible_purchases: safeReportValue(totals[0]?.eligible_purchases),
      eligible_purchase_refunds: safeReportValue(totals[0]?.eligible_purchase_refunds),
      redemptions: safeReportValue(totals[0]?.redemptions),
      reversed_redemptions: safeReportValue(totals[0]?.reversed_redemptions),
    },
    filter,
  };
}

function csvCell(value) {
  let text = value === null || value === undefined ? "" : String(value);
  if (typeof value === "string" && /^[\s\u0000-\u001f]*[=+@-]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

export function toCsv(headers, rows) {
  return "\uFEFF" + [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

async function exportReport(reportType, query, sql, timeZone, format = "csv") {
  let headers = [];
  let rows = [];
  let auditFilters = {};

  if (reportType === "transactions") {
    const page = 1, size = MAX_EXPORT_ROWS;
    const result = await queryTransactions(sql, query, timeZone, page, size);
    if (result.error) return result;
    if (result.total > MAX_EXPORT_ROWS) return { error: "يتجاوز التقرير الحد الآمن البالغ 5,000 عملية. استخدم فلاتر إضافية لتقسيم التقرير.", status: 413 };
    headers = ["رقم العملية","التاريخ","اسم العميل","رقم العميل","النوع","المبلغ","تغير النقاط","معرّف العملية","العملية الأصلية","ملاحظة"];
    rows = result.rows.map((item) => [item.id,item.created_at,item.customer_name,item.customer_id,item.tx_type,item.amount_lyd,item.points_delta,item.operation_id,item.reference_tx_id,item.note]);
    auditFilters = {
      from: query.get("from") || null, to: query.get("to") || null, type: query.get("type") || null,
      has_search: Boolean(query.get("search")), has_customer_filter: Boolean(query.get("customer_id")),
      has_transaction_filter: Boolean(query.get("transaction_id")), has_original_reference_filter: Boolean(query.get("original_transaction_id")),
    };
  } else if (reportType === "customers") {
    const range = getDateRange(query, true);
    if (range.error) return range;
    const search = escapeSearch(query.get("search"));
    const tier = query.get("tier") || null;
    if (tier && !CUSTOMER_TIERS.has(tier)) return { error: "مستوى الولاء غير صالح.", status: 400 };
    const count = await sql(
      "SELECT COUNT(*)::bigint AS total FROM customers c " +
      "WHERE c.created_at >= ($3::date::timestamp AT TIME ZONE $5) " +
      "AND c.created_at < (($4::date + 1)::timestamp AT TIME ZONE $5) " +
      "AND ($1::text IS NULL OR c.full_name ILIKE '%' || $1 || '%' OR c.phone ILIKE '%' || $1 || '%') " +
      "AND ($2::text IS NULL OR c.tier=$2)",
      [search,tier,range.from,range.to,timeZone]
    );
    if (Number(count[0]?.total || 0) > MAX_EXPORT_ROWS) return { error: "يتجاوز تقرير العملاء الحد الآمن البالغ 5,000 عميل. استخدم فلاتر إضافية.", status: 413 };
    const sort = SORTS[query.get("sort")] || SORTS.created;
    const customerRows = await sql(
      "SELECT c.id,c.full_name,c.created_at,c.tier,c.points,c.total_spent_lyd,c.qr_status FROM customers c " +
      "LEFT JOIN LATERAL (SELECT MAX(created_at) AS last_activity FROM transactions WHERE customer_id=c.id) a ON TRUE " +
      "WHERE c.created_at >= ($3::date::timestamp AT TIME ZONE $5) " +
      "AND c.created_at < (($4::date + 1)::timestamp AT TIME ZONE $5) " +
      "AND ($1::text IS NULL OR c.full_name ILIKE '%' || $1 || '%' OR c.phone ILIKE '%' || $1 || '%') " +
      "AND ($2::text IS NULL OR c.tier=$2) " +
      "ORDER BY " + sort + " DESC NULLS LAST,c.id DESC LIMIT $6",
      [search,tier,range.from,range.to,timeZone,MAX_EXPORT_ROWS]
    );
    headers = ["رقم العميل","الاسم","تاريخ التسجيل","المستوى","النقاط الحالية","المشتريات المؤهلة للولاء المسجلة","حالة QR"];
    rows = customerRows.map((item) => [item.id,item.full_name,item.created_at,item.tier,item.points,item.total_spent_lyd,item.qr_status]);
    auditFilters = { from: range.from, to: range.to, has_search: Boolean(search), tier, sort: query.get("sort") || "created" };
  } else if (["financial","loyalty"].includes(reportType)) {
    const range = getDateRange(query, true);
    if (range.error) return range;
    const [rawSummary] = await sql(OVERVIEW, [range.from,range.to,timeZone]);
    const summary = normalizeOverviewRow(rawSummary || {});
    if (reportType === "financial") {
      headers = ["الفترة من","الفترة إلى","ملاحظة البيانات التاريخية","قيمة المشتريات المؤهلة للولاء","مرتجعات القيمة المؤهلة","صافي القيمة المؤهلة","إجمالي المبلغ المحصل","المبالغ المحصلة المرتجعة","صافي المبيعات الفعلية (من الفواتير المسجلة فقط)","عدد عمليات الشراء","متوسط قيمة الشراء المؤهلة","إصدار القسائم بقيمتها الاسمية","قيمة القسائم المستخدمة","قيمة القسائم المعادة"];
      rows = [[range.from,range.to,
        "صافي المبيعات الفعلية يعتمد على الفواتير المسجلة؛ لا توجد بيانات تحصيل موثوقة للمعاملات التاريخية السابقة.",
        summary.eligible_purchase_value,summary.eligible_purchase_refunds,summary.net_eligible_purchase_value,
        summary.gross_amount_collected,summary.amount_collected_refunded,summary.actual_net_sales,
        summary.purchase_count,summary.average_eligible_purchase_value,
        summary.voucher_face_value_issued,summary.voucher_value_applied,summary.voucher_value_restored]];
    } else {
      headers = ["الفترة من","الفترة إلى","النقاط المكتسبة من المشتريات","هدية التسجيل","النقاط المستبدلة","النقاط المستعادة","النقاط المكتسبة المعكوسة","صافي حركة النقاط","النقاط الحالية المحتفظ بها","عدد القسائم الصادرة","القيمة الاسمية للقسائم","قيمة القسائم المستخدمة","قيمة القسائم المعادة"];
      rows = [[range.from,range.to,summary.points_earned,summary.registration_bonus_points,summary.points_redeemed,summary.points_restored,summary.points_earned_reversed,summary.net_points_movement,summary.points_held,summary.vouchers_issued,summary.voucher_face_value_issued,summary.voucher_value_applied,summary.voucher_value_restored]];
    }
    auditFilters = { from: range.from, to: range.to };
  } else if (reportType === "vouchers") {
    const range = getDateRange(query, true);
    if (range.error) return range;
    const status = query.get("status") || null;
    const allowedStatuses = new Set(["AVAILABLE","PARTIALLY_USED","REDEEMED","CANCELLED"]);
    if (status && !allowedStatuses.has(status)) return { error: "حالة القسيمة غير صالحة.", status: 400 };
    const count = await sql(
      "SELECT COUNT(*)::bigint AS total FROM vouchers v JOIN customers c ON c.id=v.customer_id " +
      "WHERE v.issued_at >= ($1::date::timestamp AT TIME ZONE $4) " +
      "AND v.issued_at < (($2::date + 1)::timestamp AT TIME ZONE $4) " +
      "AND ($3::text IS NULL OR v.status=$3)",
      [range.from,range.to,status,timeZone]
    );
    if (Number(count[0]?.total || 0) > MAX_EXPORT_ROWS) return { error: "تجاوز تقرير القسائم الحد الآمن البالغ 5,000 قسيمة.", status: 413 };
    const records = await sql(
      "SELECT v.voucher_code,c.full_name,c.phone,v.points_converted,v.face_value_lyd,v.remaining_value_lyd,v.status,v.issued_at,v.source_transaction_id " +
      "FROM vouchers v JOIN customers c ON c.id=v.customer_id " +
      "WHERE v.issued_at >= ($1::date::timestamp AT TIME ZONE $4) " +
      "AND v.issued_at < (($2::date + 1)::timestamp AT TIME ZONE $4) " +
      "AND ($3::text IS NULL OR v.status=$3) ORDER BY v.issued_at DESC,v.id DESC LIMIT $5",
      [range.from,range.to,status,timeZone,MAX_EXPORT_ROWS]
    );
    headers = ["رمز القسيمة","العميل","الهاتف","النقاط المحولة","القيمة الأصلية","الرصيد المتبقي","الحالة","تاريخ الإصدار","عملية الإصدار"];
    rows = records.map((item) => [item.voucher_code,item.full_name,item.phone,item.points_converted,item.face_value_lyd,item.remaining_value_lyd,item.status,item.issued_at,item.source_transaction_id]);
    auditFilters = { from: range.from, to: range.to, status };
  } else if (reportType === "tiers") {
    const tierRows = await sql(`SELECT tier,COUNT(*)::bigint AS customers FROM customers GROUP BY tier ORDER BY ${TIER_ORDER_SQL},tier`, []);
    headers = ["مستوى الولاء","عدد العملاء"];
    rows = tierRows.map((item) => [item.tier,item.customers]);
    auditFilters = { scope: "current_snapshot" };
  } else {
    return { error: "نوع التقرير غير معروف.", status: 404 };
  }

  // Include the canonical store identity in every report format (CSV, XLSX and PDF).
  headers = ["المتجر","هاتف المتجر","العنوان",...headers];
  rows = rows.map((row) => ["نفائس الدار",STORE_CONTACT_PHONE,STORE_ADDRESS,...row]);

  auditFilters.export_format = format;
  const exportFormat = String(format || "csv").toUpperCase();
  await sql(
    "INSERT INTO manager_audit_events (event_type,report_type,filter_summary,row_count,export_format,actor_role) " +
    "VALUES ('REPORT_EXPORT',$1,$2::jsonb,$3,$4,'MANAGER')",
    [reportType,JSON.stringify(auditFilters),rows.length,exportFormat]
  );
  return { headers, rows, rowCount: rows.length };
}

async function integrityReport(sql) {
  const [inconsistent, invalid, customers] = await Promise.all([
    sql(`
      WITH ledger AS (
        SELECT c.id,c.full_name,c.points AS stored_points,
          COALESCE(SUM(t.points_delta),0)::bigint AS expected_points,
          c.total_spent_lyd AS stored_spending,
          (COALESCE(SUM(t.amount_lyd) FILTER (WHERE t.tx_type='EARN'),0)
           - COALESCE(SUM(t.amount_lyd) FILTER (WHERE t.tx_type='REFUND' AND original.tx_type='EARN'),0))::numeric(14,2) AS expected_spending,
          c.tier AS stored_tier
        FROM customers c
        LEFT JOIN transactions t ON t.customer_id=c.id
        LEFT JOIN transactions original ON original.id=t.reference_tx_id
        GROUP BY c.id,c.full_name,c.points,c.total_spent_lyd,c.tier
      )
      SELECT id AS customer_id,full_name AS customer_name,stored_points,expected_points,
        stored_points-expected_points AS points_difference,stored_spending,expected_spending,
        ROUND(stored_spending-expected_spending,2) AS spending_difference,stored_tier,
        ${EXPECTED_TIER_SQL} AS expected_tier
      FROM ledger
      WHERE stored_points<>expected_points
        OR ROUND(stored_spending-expected_spending,2)<>0
        OR stored_tier<>${EXPECTED_TIER_SQL}
        OR stored_points<0 OR expected_points<0 OR stored_spending<0 OR expected_spending<0
      ORDER BY id
    `, []),
    sql(`
      SELECT t.id AS transaction_id,t.customer_id,t.tx_type,t.amount_lyd,t.points_delta,t.reference_tx_id,
        CASE
          WHEN t.tx_type NOT IN ('EARN','REDEEM','BONUS','REFUND') THEN 'Unknown transaction type'
          WHEN t.amount_lyd<0 THEN 'Negative transaction amount'
          WHEN t.tx_type='EARN' AND (t.amount_lyd<0 OR t.points_delta<0 OR (t.amount_lyd>=5 AND t.points_delta=0)) THEN 'Invalid EARN amount or points direction'
          WHEN t.tx_type='BONUS' AND (t.amount_lyd<>0 OR t.points_delta<=0) THEN 'Invalid BONUS amount or points direction'
          WHEN t.tx_type='REDEEM' AND (t.amount_lyd<=0 OR t.points_delta>=0) THEN 'Invalid REDEEM amount or points direction'
          WHEN t.tx_type='REFUND' AND (original.id IS NULL OR original.customer_id<>t.customer_id
            OR original.tx_type NOT IN ('EARN','REDEEM') OR original.amount_lyd<>t.amount_lyd
            OR original.points_delta<>-t.points_delta) THEN 'REFUND does not exactly reverse an eligible transaction'
          WHEN t.tx_type<>'REFUND' AND t.reference_tx_id IS NOT NULL THEN 'Non-REFUND transaction has an original reference'
          ELSE 'Unknown transaction invariant violation'
        END AS issue
      FROM transactions t LEFT JOIN transactions original ON original.id=t.reference_tx_id
      WHERE t.tx_type NOT IN ('EARN','REDEEM','BONUS','REFUND') OR t.amount_lyd<0
        OR (t.tx_type='EARN' AND (t.points_delta<0 OR (t.amount_lyd>=5 AND t.points_delta=0)))
        OR (t.tx_type='BONUS' AND (t.amount_lyd<>0 OR t.points_delta<=0))
        OR (t.tx_type='REDEEM' AND (t.amount_lyd<=0 OR t.points_delta>=0))
        OR (t.tx_type='REFUND' AND (t.reference_tx_id IS NULL OR original.id IS NULL
          OR original.customer_id<>t.customer_id OR original.tx_type NOT IN ('EARN','REDEEM')
          OR original.amount_lyd<>t.amount_lyd OR original.points_delta<>-t.points_delta))
        OR (t.tx_type<>'REFUND' AND t.reference_tx_id IS NOT NULL)
      ORDER BY t.id
    `, []),
    sql("SELECT id,full_name,phone FROM customers WHERE phone IS NOT NULL ORDER BY id", []),
  ]);

  const byPhone = new Map();
  for (const customer of customers) {
    const key = normalizePhone(customer.phone);
    if (!key) continue;
    const group = byPhone.get(key) || [];
    group.push({ customer_id: customer.id, customer_name: customer.full_name, stored_phone: customer.phone });
    byPhone.set(key, group);
  }
  const duplicatePhoneGroups = [...byPhone.entries()]
    .filter(([, group]) => group.length > 1)
    .map(([normalized_phone, group]) => ({ normalized_phone, customers: group }));

  const duplicateReversals = await sql(
    "SELECT reference_tx_id,COUNT(*)::int AS count FROM transactions WHERE reference_tx_id IS NOT NULL GROUP BY reference_tx_id HAVING COUNT(*)>1 ORDER BY reference_tx_id",
    []
  );
  return {
    checked_at: new Date().toISOString(),
    mode: "read-only",
    inconsistent_customers: inconsistent,
    invalid_transactions: invalid,
    duplicate_phone_groups: duplicatePhoneGroups,
    duplicate_reversals: duplicateReversals,
    summary: {
      inconsistent_customer_count: inconsistent.length,
      invalid_transaction_count: invalid.length,
      potential_duplicate_phone_group_count: duplicatePhoneGroups.length,
      duplicate_reversal_reference_count: duplicateReversals.length,
      customers_scanned: customers.length,
    },
  };
}

export async function handleManager(request, {
  sql, env = {}, isHttps, requireAdminAuth, json, html, csv,
}) {
  const url = new URL(request.url);
  const path = url.pathname;
  const query = url.searchParams;
  const get = request.method === "GET";
  const businessTimeZone = getBusinessTimeZone(env.BUSINESS_TZ);

  if (get && path === "/manager") {
    return html(renderManagerPage(env.CURRENCY || "د.ل", businessTimeZone));
  }

  if (request.method === "POST" && path === "/api/manager/login") {
    const body = await request.json().catch(() => ({}));
    const auth = await requireAdminAuth(request, body, sql, env);
    if (!auth.ok) return auth.response;
    const token = [...crypto.getRandomValues(new Uint8Array(32))]
      .map((byte) => byte.toString(16).padStart(2, "0")).join("");
    await sql("DELETE FROM manager_sessions WHERE expires_at <= NOW()", []);
    await sql(
      "INSERT INTO manager_sessions (token_hash,expires_at) VALUES ($1,NOW()+make_interval(secs => $2::int))",
      [await sha256Hex(token),TTL]
    );
    return json({ ok: true }, 200, { "Set-Cookie": cookie(token, TTL, isHttps) });
  }

  const token = readToken(request);
  const hash = token && (await sha256Hex(token));
  if (request.method === "POST" && path === "/api/manager/logout") {
    if (hash) await sql("DELETE FROM manager_sessions WHERE token_hash=$1", [hash]);
    return json({ ok: true }, 200, { "Set-Cookie": cookie("", 0, isHttps) });
  }

  const valid = hash && (await sql(
    "SELECT 1 FROM manager_sessions WHERE token_hash=$1 AND expires_at>NOW()",
    [hash]
  )).length;
  if (!valid) return json({ error: "يرجى تسجيل دخول المدير." }, 401);
  const routeParts = path.split("/");
  if (request.method === "POST" && routeParts.length === 6 && routeParts[1] === "api" &&
      routeParts[2] === "manager" && routeParts[3] === "vouchers" && routeParts[5] === "cancel" &&
      /^[0-9a-f-]{36}$/i.test(routeParts[4])) {
    const reasonBody = await request.json().catch(() => ({}));
    const reason = String(reasonBody.reason || "").trim();
    if (reason.length < 8 || reason.length > 500) {
      return json({ error: "يرجى إدخال سبب واضح للتصحيح (8 إلى 500 حرف)." }, 400);
    }
    const cancelled = await sql(
      "WITH prior AS (" +
      " SELECT id,customer_id,remaining_value_lyd FROM vouchers WHERE id=$1::uuid FOR UPDATE" +
      "), changed AS (" +
      " UPDATE vouchers v SET status='CANCELLED',remaining_value_lyd=0 " +
      " FROM prior p WHERE v.id=p.id AND v.status IN ('AVAILABLE','PARTIALLY_USED') " +
      " AND p.remaining_value_lyd>0 RETURNING v.id,v.customer_id" +
      "), event_insert AS (" +
      " INSERT INTO voucher_events(event_id,voucher_id,customer_id,event_type,amount_lyd," +
      " previous_balance_lyd,new_balance_lyd,operation_id,actor_role,actor_ref,reason) " +
      " SELECT $2::uuid,p.id,p.customer_id,'CANCELLED',p.remaining_value_lyd," +
      " p.remaining_value_lyd,0,'VOUCHER_MANAGER_CANCEL:'||p.id::text,'MANAGER','MANAGER',$3 " +
      " FROM prior p JOIN changed c ON c.id=p.id RETURNING id" +
      "), audit_insert AS (" +
      " INSERT INTO manager_audit_events(event_type,report_type,filter_summary,row_count,actor_role) " +
      " SELECT 'VOUCHER_CORRECTION','vouchers',jsonb_build_object('voucher_id',$1::text,'reason',$3),1,'MANAGER' " +
      " FROM event_insert RETURNING id" +
      ") " +
      " SELECT c.id,p.customer_id,p.remaining_value_lyd AS cancelled_value_lyd " +
      " FROM changed c JOIN prior p ON p.id=c.id",
      [routeParts[4],crypto.randomUUID(),reason]
    );
    if (!cancelled.length) return json({ error: "القسيمة غير موجودة أو لم تعد قابلة للإلغاء. تحقق من سجل أحداثها." }, 409);
    return json({ ok: true, voucher: cancelled[0], message: "تم إلغاء رصيد القسيمة المتبقي وتسجيل سبب التصحيح." });
  }

  if (!get) return json({ error: "Not found" }, 404);
  if (path === "/api/manager/session") return json({ authenticated: true });

  if (path === "/api/manager/overview") {
    const range = getDateRange(query, true);
    if (range.error) return json({ error: range.error }, 400);
    const [data] = await sql(OVERVIEW, [range.from,range.to,businessTimeZone]);
    return json(normalizeOverviewRow(data || {}));
  }

  if (path === "/api/manager/analytics") {
    const range = getDateRange(query, true);
    if (range.error) return json({ error: range.error }, 400);
    const rows = await sql(ANALYTICS, [range.from,range.to,businessTimeZone]);
    return json({ rows: (rows || []).map(normalizeAnalyticsRow) });
  }

  if (path === "/api/manager/transactions") {
    const page = getPage(query, 50, [25,50,100]);
    const result = await queryTransactions(sql, query, businessTimeZone, page.page, page.size);
    if (result.error) return json({ error: result.error }, result.status || 400);
    return json({ rows: result.rows,total: result.total,page: result.page,size: result.size,totals: result.totals });
  }

  if (path === "/api/manager/integrity") {
    return json(await integrityReport(sql));
  }

  if (path === "/api/manager/vouchers") {
    const page = getPage(query,50,[25,50,100]);
    const status = query.get("status") || null;
    const allowedStatuses = new Set(["AVAILABLE","PARTIALLY_USED","REDEEMED","CANCELLED"]);
    if (status && !allowedStatuses.has(status)) return json({ error: "حالة القسيمة غير صالحة." }, 400);
    const search = escapeSearch(query.get("search"));
    const range = getDateRange(query,true);
    if (range.error) return json({ error: range.error }, 400);
    const totalRows = await sql(
      "SELECT COUNT(*)::bigint AS total FROM vouchers v JOIN customers c ON c.id=v.customer_id " +
      "WHERE v.issued_at >= ($1::date::timestamp AT TIME ZONE $4) " +
      "AND v.issued_at < (($2::date + 1)::timestamp AT TIME ZONE $4) " +
      "AND ($3::text IS NULL OR v.status=$3) " +
      "AND ($5::text IS NULL OR v.voucher_code ILIKE '%'||$5||'%' OR c.full_name ILIKE '%'||$5||'%' OR c.phone ILIKE '%'||$5||'%')",
      [range.from,range.to,status,businessTimeZone,search]
    );
    const summary = await sql(
      "SELECT COUNT(*)::bigint AS total_vouchers," +
      "COUNT(*) FILTER (WHERE v.status='AVAILABLE')::bigint AS available_vouchers," +
      "COUNT(*) FILTER (WHERE v.status='PARTIALLY_USED')::bigint AS partially_used_vouchers," +
      "COUNT(*) FILTER (WHERE v.status='REDEEMED')::bigint AS redeemed_vouchers," +
      "COUNT(*) FILTER (WHERE v.status='CANCELLED')::bigint AS cancelled_vouchers," +
      "COALESCE(SUM(v.face_value_lyd),0) AS issued_face_value," +
      "COALESCE(SUM(v.remaining_value_lyd),0) AS outstanding_value," +
      "COALESCE(SUM(v.face_value_lyd-v.remaining_value_lyd),0) AS consumed_or_cancelled_value " +
      "FROM vouchers v JOIN customers c ON c.id=v.customer_id " +
      "WHERE v.issued_at >= ($1::date::timestamp AT TIME ZONE $3) " +
      "AND v.issued_at < (($2::date + 1)::timestamp AT TIME ZONE $3) " +
      "AND ($4::text IS NULL OR v.voucher_code ILIKE '%'||$4||'%' OR c.full_name ILIKE '%'||$4||'%' OR c.phone ILIKE '%'||$4||'%')",
      [range.from,range.to,businessTimeZone,search]
    );
    const rows = await sql(
      "SELECT v.id,v.voucher_code,v.customer_id,c.full_name,c.phone,v.points_converted," +
      "v.face_value_lyd,v.remaining_value_lyd,v.status,v.issued_at,v.issued_by,v.source_transaction_id," +
      "(SELECT COUNT(*)::int FROM voucher_events e WHERE e.voucher_id=v.id) AS event_count " +
      "FROM vouchers v JOIN customers c ON c.id=v.customer_id " +
      "WHERE v.issued_at >= ($1::date::timestamp AT TIME ZONE $4) " +
      "AND v.issued_at < (($2::date + 1)::timestamp AT TIME ZONE $4) " +
      "AND ($3::text IS NULL OR v.status=$3) " +
      "AND ($5::text IS NULL OR v.voucher_code ILIKE '%'||$5||'%' OR c.full_name ILIKE '%'||$5||'%' OR c.phone ILIKE '%'||$5||'%') " +
      "ORDER BY v.issued_at DESC,v.id DESC LIMIT $6 OFFSET $7",
      [range.from,range.to,status,businessTimeZone,search,page.size,page.offset]
    );
    return json({ rows,total:Number(totalRows[0]?.total||0),summary:summary[0]||{},page:page.page,size:page.size,from:range.from,to:range.to,status });
  }

  const voucherEventsMatch = path.match(/^\/api\/manager\/vouchers\/([0-9a-f-]{36})\/events$/i);
  if (get && voucherEventsMatch) {
    const events = await sql(
      "SELECT e.event_type,e.amount_lyd,e.previous_balance_lyd,e.new_balance_lyd,e.invoice_id," +
      "e.operation_id,e.actor_role,e.actor_ref,e.reason,e.created_at " +
      "FROM voucher_events e JOIN vouchers v ON v.id=e.voucher_id " +
      "WHERE v.id=$1::uuid ORDER BY e.created_at DESC,e.id DESC LIMIT 500",
      [voucherEventsMatch[1]]
    );
    return json({events});
  }

  if (path.startsWith("/api/manager/export/")) {
    const reportType = path.slice("/api/manager/export/".length);
    const format = query.get("format") || "csv";
    if (!["csv", "xlsx", "pdf"].includes(format)) {
      return json({ error: "صيغة التصدير غير مدعومة." }, 400);
    }

    const report = await exportReport(reportType, query, sql, businessTimeZone, format);
    if (report.error) return json({ error: report.error }, report.status || 400);

    const dateStamp = new Date().toISOString().slice(0,10);
    const filename = "nafaes-" + reportType + "-" + dateStamp + "." + format;
    if (format === "pdf") {
      const titles = {
        customers: "تقرير العملاء",
        transactions: "سجل العمليات",
        financial: "ملخص النشاط المالي",
        loyalty: "ملخص نشاط الولاء",
        tiers: "توزيع مستويات العملاء",
    vouchers: "سجل قسائم المشتريات",
      };
      return json({
        report_type: reportType,
        title: titles[reportType] || "تقرير نفائس الدار",
        generated_at: new Date().toISOString(),
        headers: report.headers,
        rows: report.rows,
      }, 200, { "Cache-Control": "no-store, private" });
    }

    if (format === "xlsx") {
      return new Response(toXlsx(report.headers, report.rows), {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": 'attachment; filename="' + filename + '"' ,
          "Cache-Control": "no-store, private",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    const body = toCsv(report.headers, report.rows);
    if (typeof csv === "function") return csv(body, filename);
    return new Response(body, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="' + filename + '"' ,
        "Cache-Control": "no-store, private",
      },
    });
  }

  if (path === "/api/manager/customers") {
    const search = escapeSearch(query.get("search"));
    const page = getPage(query, 25, [10,25,50]);
    const tier = query.get("tier") || null;
    if (tier && !CUSTOMER_TIERS.has(tier)) return json({ error: "مستوى الولاء غير صالح." }, 400);
    const totalRows = await sql(
      "SELECT COUNT(*)::bigint AS total FROM customers c WHERE ($1::text IS NULL OR c.full_name ILIKE '%' || $1 || '%' OR c.phone ILIKE '%' || $1 || '%') AND ($2::text IS NULL OR c.tier=$2)",
      [search,tier]
    );
    const rows = await sql(
      "SELECT " + FIELDS + ",a.last_activity FROM customers c " +
      "LEFT JOIN LATERAL (SELECT MAX(created_at) AS last_activity FROM transactions WHERE customer_id=c.id) a ON TRUE " +
      "WHERE ($1::text IS NULL OR c.full_name ILIKE '%' || $1 || '%' OR c.phone ILIKE '%' || $1 || '%') " +
      "AND ($2::text IS NULL OR c.tier=$2) " +
      "ORDER BY " + (SORTS[query.get("sort")] || SORTS.created) + " DESC NULLS LAST,c.id DESC LIMIT $3 OFFSET $4",
      [search,tier,page.size,page.offset]
    );
    return json({ rows,total:Number(totalRows[0]?.total || 0),page:page.page,size:page.size });
  }

  const customerMatch = path.match(/^\/api\/manager\/customers\/(\d{1,9})$/);
  if (customerMatch) {
    const id = Number(customerMatch[1]);
    const [customer] = await sql("SELECT " + FIELDS + " FROM customers c WHERE c.id=$1", [id]);
    if (!customer) return json({ error: "العميل غير موجود." }, 404);

    const [activity] = await sql(
      `SELECT
        COALESCE(SUM(t.amount_lyd) FILTER (WHERE t.tx_type='EARN'),0) AS eligible_purchases,
        COALESCE(SUM(t.amount_lyd) FILTER (WHERE t.tx_type='REFUND' AND original.tx_type='EARN'),0) AS eligible_purchase_refunds,
        COALESCE(SUM(t.amount_lyd) FILTER (WHERE t.tx_type='EARN'),0)
          - COALESCE(SUM(t.amount_lyd) FILTER (WHERE t.tx_type='REFUND' AND original.tx_type='EARN'),0) AS net_purchases,
        COALESCE(SUM(t.amount_lyd) FILTER (WHERE t.tx_type='REDEEM'),0) AS redemptions,
        MAX(t.created_at) AS last_activity
      FROM transactions t
      LEFT JOIN transactions original ON original.id=t.reference_tx_id
      WHERE t.customer_id=$1`,
      [id]
    );
    const transactionPage = getPage(query,50,[25,50,100]);
    const [transactionCount] = await sql("SELECT COUNT(*)::bigint AS total FROM transactions WHERE customer_id=$1", [id]);
    const transactions = await sql(
      "SELECT id,created_at,tx_type,amount_lyd,points_delta,note,reference_tx_id,operation_id " +
      "FROM transactions WHERE customer_id=$1 ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3",
      [id,transactionPage.size,transactionPage.offset]
    );
    return json({
      customer,
      activity: {
        eligible_purchases: safeReportValue(activity?.eligible_purchases),
        eligible_purchase_refunds: safeReportValue(activity?.eligible_purchase_refunds),
        net_purchases: safeReportValue(activity?.net_purchases),
        redemptions: safeReportValue(activity?.redemptions),
        last_activity: activity?.last_activity ?? null,
      },
      transactions,
      transactionTotal: Number(transactionCount?.total || 0),
      transactionPage: transactionPage.page,
      transactionSize: transactionPage.size,
    });
  }
  return json({ error: "Not found" }, 404);
}
