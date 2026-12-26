/**
 * Pure manager report canonicalization helpers and use-case factory.
 * Keeps reporting field normalization strictly decoupled from HTTP and SQL.
 */
export const OVERVIEW_REPORT_KEYS = Object.freeze([
  "eligible_purchase_value", "eligible_purchase_refunds", "net_eligible_purchase_value",
  "purchase_count", "purchase_refund_count", "average_eligible_purchase_value",
  "gross_redemption_value", "reversed_redemption_value", "net_redemption_value",
  "points_earned", "registration_bonus_points", "points_redeemed", "points_restored",
  "points_earned_reversed", "net_points_movement", "buyers", "repeat_customers",
  "gross_amount_collected", "amount_collected_refunded", "actual_net_sales",
  "vouchers_issued", "voucher_face_value_issued", "voucher_value_applied", "voucher_value_restored",
  "customers", "new_customers", "points_held", "avg_lifetime", "bronze", "silver", "gold",
]);

export const ANALYTICS_NUMERIC_KEYS = Object.freeze([
  "purchases", "eligible_purchase_refunds", "net_eligible_purchase_value",
  "amount_collected", "amount_collected_refunded", "actual_net_sales",
  "redemptions", "redemption_refunds", "points_earned", "registration_bonus_points",
  "points_redeemed", "points_reversed", "points_restored", "new_customers",
]);

export function safeReportValue(value) {
  if (value === null || value === undefined || value === "") return 0;
  const n = Number(value);
  return Number.isFinite(n) ? value : 0;
}

export function normalizeOverviewReport(row = {}) {
  const out = {};
  for (const key of OVERVIEW_REPORT_KEYS) out[key] = safeReportValue(row[key]);
  return out;
}

export function normalizeAnalyticsReportRow(row = {}) {
  const out = { day: String(row.day ?? "") };
  for (const key of ANALYTICS_NUMERIC_KEYS) out[key] = safeReportValue(row[key]);
  return out;
}

export function makeGenerateManagerReportUseCase({ reportRepository }) {
  if (!reportRepository) throw new Error("reportRepository is required.");
  return {
    async getOverview({ from, to, timeZone }) {
      const row = await reportRepository.fetchOverview({ from, to, timeZone });
      return normalizeOverviewReport(row || {});
    },
    async getAnalytics({ from, to, timeZone }) {
      const rows = await reportRepository.fetchAnalytics({ from, to, timeZone });
      return { rows: (rows || []).map(normalizeAnalyticsReportRow) };
    },
  };
}
