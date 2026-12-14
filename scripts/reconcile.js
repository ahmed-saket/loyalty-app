import { neon } from "@neondatabase/serverless";
import { normalizePhone } from "../src/qr.js";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is required. This utility performs SELECT-only reconciliation.");
  process.exit(1);
}

const sql = neon(databaseUrl);

const rows = await sql`
  WITH ledger AS (
    SELECT
      c.id,
      c.full_name,
      c.points AS stored_points,
      COALESCE(SUM(t.points_delta), 0)::bigint AS expected_points,
      c.total_spent_lyd AS stored_spending,
      (
        COALESCE(SUM(t.amount_lyd) FILTER (WHERE t.tx_type = 'EARN'), 0)
        - COALESCE(SUM(original.amount_lyd)
            FILTER (WHERE t.tx_type = 'REFUND' AND original.tx_type = 'EARN'), 0)
      )::numeric(14,2) AS expected_spending,
      c.tier AS stored_tier
    FROM customers c
    LEFT JOIN transactions t ON t.customer_id = c.id
    LEFT JOIN transactions original ON original.id = t.reference_tx_id
    GROUP BY c.id, c.full_name, c.points, c.total_spent_lyd, c.tier
  )
  SELECT
    id AS customer_id,
    full_name AS customer_name,
    stored_points,
    expected_points,
    (stored_points - expected_points) AS points_difference,
    stored_spending,
    expected_spending,
    ROUND(stored_spending - expected_spending, 2) AS spending_difference,
    stored_tier,
    CASE
      WHEN expected_points >= 1000 THEN 'ذهبي'
      WHEN expected_points >= 300 THEN 'فضي'
      ELSE 'برونزي'
    END AS expected_tier
  FROM ledger
  WHERE stored_points <> expected_points
     OR ROUND(stored_spending - expected_spending, 2) <> 0
     OR stored_tier <> CASE
       WHEN expected_points >= 1000 THEN 'ذهبي'
       WHEN expected_points >= 300 THEN 'فضي'
       ELSE 'برونزي'
     END
     OR stored_points < 0
     OR expected_points < 0
     OR stored_spending < 0
     OR expected_spending < 0
  ORDER BY id
`;

const invalidTransactions = await sql`
  SELECT
    t.id AS transaction_id,
    t.customer_id,
    t.tx_type,
    t.amount_lyd,
    t.points_delta,
    t.reference_tx_id,
    CASE
      WHEN t.tx_type = 'EARN' AND (t.amount_lyd <= 0 OR t.points_delta <= 0)
        THEN 'Invalid EARN amount or points direction'
      WHEN t.tx_type = 'REDEEM' AND t.points_delta >= 0
        THEN 'Invalid REDEEM points direction'
      WHEN t.tx_type = 'REFUND' AND t.reference_tx_id IS NULL
        THEN 'REFUND has no original transaction reference'
      WHEN t.tx_type = 'REFUND' AND (
        original.id IS NULL OR original.customer_id <> t.customer_id
        OR original.tx_type NOT IN ('EARN','REDEEM')
        OR original.amount_lyd <> t.amount_lyd
        OR original.points_delta <> -t.points_delta
      ) THEN 'REFUND does not exactly reverse an eligible transaction'
      WHEN t.tx_type <> 'REFUND' AND t.reference_tx_id IS NOT NULL
        THEN 'Non-REFUND transaction has an original reference'
      ELSE 'Unknown transaction invariant violation'
    END AS issue
  FROM transactions t
  LEFT JOIN transactions original ON original.id = t.reference_tx_id
  WHERE
    (t.tx_type = 'EARN' AND (t.amount_lyd <= 0 OR t.points_delta <= 0))
    OR (t.tx_type = 'REDEEM' AND t.points_delta >= 0)
    OR (t.tx_type = 'REFUND' AND (
      t.reference_tx_id IS NULL OR original.id IS NULL
      OR original.customer_id <> t.customer_id
      OR original.tx_type NOT IN ('EARN','REDEEM')
      OR original.amount_lyd <> t.amount_lyd
      OR original.points_delta <> -t.points_delta
    ))
    OR (t.tx_type <> 'REFUND' AND t.reference_tx_id IS NOT NULL)
  ORDER BY t.id
`;

const customers = await sql`
  SELECT id, full_name, phone
  FROM customers
  WHERE phone IS NOT NULL
  ORDER BY id
`;

const byCanonicalPhone = new Map();
for (const customer of customers) {
  const key = normalizePhone(customer.phone);
  if (!key) continue;
  const group = byCanonicalPhone.get(key) || [];
  group.push({
    customer_id: customer.id,
    customer_name: customer.full_name,
    stored_phone: customer.phone,
  });
  byCanonicalPhone.set(key, group);
}
const duplicatePhoneGroups = [...byCanonicalPhone.entries()]
  .filter(([, group]) => group.length > 1)
  .map(([normalized_phone, customers]) => ({ normalized_phone, customers }));

console.log(JSON.stringify({
  generated_at: new Date().toISOString(),
  mode: "read-only",
  inconsistent_customers: rows,
  invalid_transaction_records: invalidTransactions,
  potential_duplicate_phone_groups: duplicatePhoneGroups,
  summary: {
    inconsistent_customer_count: rows.length,
    invalid_transaction_count: invalidTransactions.length,
    potential_duplicate_phone_group_count: duplicatePhoneGroups.length,
    customers_scanned: customers.length,
  },
}, null, 2));
