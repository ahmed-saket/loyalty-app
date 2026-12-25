import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { sha256Hex } from "../src/auth.js";
import { handleManager } from "../src/manager.js";

const databaseUrl = process.env.TEST_DATABASE_URL;
const CUSTOMER_COUNT = 10_000;
const TRANSACTIONS_PER_CUSTOMER = 10;
const TRANSACTION_COUNT = CUSTOMER_COUNT * TRANSACTIONS_PER_CUSTOMER;
const DAYS = 30;
const MAX_ENDPOINT_MS = 30_000;
const MAX_PAGE_RESPONSE_BYTES = 300_000;

const TO = new Date().toISOString().slice(0, 10);
const fromDate = new Date(TO + "T00:00:00.000Z");
fromDate.setUTCDate(fromDate.getUTCDate() - DAYS + 1);
const FROM = fromDate.toISOString().slice(0, 10);

test("manager APIs handle 10,000 customers and 100,000 realistic transactions", {
  skip: !databaseUrl,
  timeout: 240_000,
}, async (t) => {
  const client = new pg.Client({ connectionString: databaseUrl });
  const schema = "manager_load_" + randomUUID().replace(/-/g, "");
  const token = "d".repeat(64);
  await client.connect();

  try {
    // All fixture tables and indexes live in a disposable schema. The real
    // database's public tables and customer/transaction records are untouched.
    await client.query('CREATE SCHEMA "' + schema + '"');
    await client.query('SET search_path TO "' + schema + '"');
    await client.query("SET TIME ZONE 'UTC'");
    const canonicalSchema = await readFile(new URL("../schema.sql", import.meta.url), "utf8");
    await client.query(canonicalSchema);

    // Create a varied customer base with points, spending, tiers, and
    // registration timestamps that reconcile exactly to the ledger below.
    await client.query(
      `WITH fixture AS (
         SELECT
           g,
           (20 + (g % 15) * 10)::int AS points_per_purchase,
           (g % 3 = 0) AS refund_purchase
         FROM generate_series(1,$1) AS g
       ),
       balances AS (
         SELECT *,
           8 * points_per_purchase
             - CASE WHEN refund_purchase THEN points_per_purchase + 50 ELSE 0 END AS closing_points,
           (8 - CASE WHEN refund_purchase THEN 1 ELSE 0 END)
             * (points_per_purchase::numeric / 10) AS lifetime_spending
         FROM fixture
       )
       INSERT INTO customers(full_name,phone,points,total_spent_lyd,tier,created_at)
       SELECT
         'Load Customer ' || LPAD(g::text,5,'0'),
         '091' || LPAD(g::text,7,'0'),
         closing_points,
         lifetime_spending,
         CASE
           WHEN closing_points >= 1000 THEN 'ذهبي'
           WHEN closing_points >= 300 THEN 'فضي'
           ELSE 'برونزي'
         END,
         DATE_TRUNC('day', NOW()) - ((g % $2) * INTERVAL '1 day') + INTERVAL '12 hours'
       FROM balances`,
      [CUSTOMER_COUNT,DAYS]
    );

    // Eight purchases per customer, with varied purchase values and dates.
    await client.query(
      `INSERT INTO transactions(customer_id,tx_type,amount_lyd,points_delta,note,operation_id,created_at)
       SELECT
         c.id,
         'EARN',
         (20 + (c.id % 15) * 10)::numeric / 10,
         20 + (c.id % 15) * 10,
         'Synthetic load-test purchase',
         'load-earn-' || c.id || '-' || series.slot,
         DATE_TRUNC('day', NOW()) - ((c.id % $1) * INTERVAL '1 day')
              + INTERVAL '12 hours' - ((9 - series.slot) * INTERVAL '1 minute')
       FROM customers c
       CROSS JOIN generate_series(1,8) AS series(slot)`,
      [DAYS]
    );

    // One redemption per customer.
    await client.query(
      `INSERT INTO transactions(customer_id,tx_type,amount_lyd,points_delta,note,operation_id,created_at)
       SELECT
         c.id,
         'REDEEM',
         5.00,
         -50,
         'Synthetic load-test redemption',
         'load-redeem-' || c.id,
         DATE_TRUNC('day', NOW()) - ((c.id % $1) * INTERVAL '1 day') + INTERVAL '12 hours 1 minute'
       FROM customers c`,
      [DAYS]
    );

    // One valid reversal per customer: one third reverse a purchase and the
    // remainder reverse a redemption. The schema's real refund trigger checks
    // every reference, amount, customer, and points direction.
    await client.query(
      `WITH refund_sources AS (
         SELECT
           c.id AS customer_id,
           CASE WHEN c.id % 3 = 0 THEN purchase.id ELSE redemption.id END AS original_id
         FROM customers c
         JOIN transactions purchase
           ON purchase.customer_id = c.id
          AND purchase.operation_id = 'load-earn-' || c.id || '-1'
         JOIN transactions redemption
           ON redemption.customer_id = c.id
          AND redemption.operation_id = 'load-redeem-' || c.id
       )
       INSERT INTO transactions(
         customer_id,tx_type,amount_lyd,points_delta,reference_tx_id,
         note,operation_id,created_at
       )
       SELECT
         original.customer_id,
         'REFUND',
         original.amount_lyd,
         -original.points_delta,
         original.id,
         'Synthetic load-test reversal',
         'load-refund-' || original.customer_id,
         DATE_TRUNC('day', NOW()) - ((original.customer_id % $1) * INTERVAL '1 day') + INTERVAL '13 hours'
       FROM refund_sources
       JOIN transactions original ON original.id = refund_sources.original_id`,
      [DAYS]
    );

    await client.query("ANALYZE customers");
    await client.query("ANALYZE transactions");

    const seeded = await client.query(
      `SELECT
         (SELECT COUNT(*)::int FROM customers) AS customers,
         (SELECT COUNT(*)::int FROM transactions) AS transactions,
         (SELECT COUNT(*)::int FROM transactions WHERE tx_type='EARN') AS purchases,
         (SELECT COUNT(*)::int FROM transactions WHERE tx_type='REDEEM') AS redemptions,
         (SELECT COUNT(*)::int FROM transactions WHERE tx_type='REFUND') AS refunds`
    );
    assert.deepEqual(seeded.rows[0], {
      customers: CUSTOMER_COUNT,
      transactions: TRANSACTION_COUNT,
      purchases: CUSTOMER_COUNT * 8,
      redemptions: CUSTOMER_COUNT,
      refunds: CUSTOMER_COUNT,
    });

    await client.query(
      "INSERT INTO manager_sessions(token_hash,expires_at) VALUES ($1,NOW()+INTERVAL '1 hour')",
      [await sha256Hex(token)]
    );

    const sql = async (statement, params = []) => (await client.query(statement, params)).rows;
    const deps = {
      sql,
      env: { BUSINESS_TZ: "UTC" },
      json: (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
        status,
        headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
      }),
    };

    const measurements = [];
    const call = async (path, label) => {
      const started = performance.now();
      const response = await handleManager(
        new Request("https://shop.test" + path, {
          headers: { Cookie: "nafaes_mgr_sid=" + token },
        }),
        deps
      );
      const body = await response.text();
      const elapsed = performance.now() - started;
      assert.equal(response.status, 200, label + " should return HTTP 200: " + body.slice(0, 500));
      assert.ok(elapsed < MAX_ENDPOINT_MS,
        label + " exceeded " + MAX_ENDPOINT_MS + "ms (" + elapsed.toFixed(1) + "ms)");
      const responseBytes = Buffer.byteLength(body, "utf8");
      assert.ok(responseBytes < MAX_PAGE_RESPONSE_BYTES,
        label + " returned an unexpectedly large payload (" + responseBytes + " bytes)");
      const result = { data: JSON.parse(body), elapsed, responseBytes };
      measurements.push({ label, elapsed, responseBytes });
      return result;
    };

    const expected = (await client.query(
      `SELECT
         COUNT(*)::int AS transactions,
         COALESCE(SUM(t.amount_lyd) FILTER (WHERE t.tx_type='EARN'),0)::numeric AS eligible_purchases,
         COALESCE(SUM(t.amount_lyd) FILTER (WHERE t.tx_type='REFUND' AND original.tx_type='EARN'),0)::numeric AS eligible_purchase_refunds,
         COALESCE(SUM(t.amount_lyd) FILTER (WHERE t.tx_type='REDEEM'),0)::numeric AS redemptions,
         COALESCE(SUM(t.amount_lyd) FILTER (WHERE t.tx_type='REFUND' AND original.tx_type='REDEEM'),0)::numeric AS reversed_redemptions
       FROM transactions t
       LEFT JOIN transactions original ON original.id=t.reference_tx_id`
    )).rows[0];

    const heapBefore = process.memoryUsage().heapUsed;

    const overview = await call(
      "/api/manager/overview?from=" + FROM + "&to=" + TO,
      "manager overview"
    );
    assert.equal(Number(overview.data.customers), CUSTOMER_COUNT);
    assert.equal(Number(overview.data.eligible_purchase_value), Number(expected.eligible_purchases));
    assert.equal(Number(overview.data.eligible_purchase_refunds), Number(expected.eligible_purchase_refunds));
    assert.equal(Number(overview.data.purchase_count), CUSTOMER_COUNT * 8);
    assert.equal(Number(overview.data.gross_redemption_value), Number(expected.redemptions));
    assert.equal(Number(overview.data.reversed_redemption_value), Number(expected.reversed_redemptions));

    const analytics = await call(
      "/api/manager/analytics?from=" + FROM + "&to=" + TO,
      "manager analytics"
    );
    assert.equal(analytics.data.rows.length, DAYS);
    assert.equal(
      analytics.data.rows.reduce((sum,row) => sum + Number(row.purchases),0),
      Number(expected.eligible_purchases)
    );

    const firstCustomerPage = await call(
      "/api/manager/customers?page=1&size=50&sort=spent",
      "first customer page"
    );
    const lastCustomerPage = await call(
      "/api/manager/customers?page=200&size=50&sort=spent",
      "deep customer page"
    );
    assert.equal(firstCustomerPage.data.total, CUSTOMER_COUNT);
    assert.equal(firstCustomerPage.data.rows.length, 50);
    assert.equal(lastCustomerPage.data.total, CUSTOMER_COUNT);
    assert.equal(lastCustomerPage.data.rows.length, 50);
    const firstCustomerIds = new Set(firstCustomerPage.data.rows.map((row) => Number(row.id)));
    assert.ok(lastCustomerPage.data.rows.every((row) => !firstCustomerIds.has(Number(row.id))),
      "first and last customer pages must not overlap");

    const firstTransactionPage = await call(
      "/api/manager/transactions?page=1&size=100",
      "first transaction page"
    );
    const lastTransactionPage = await call(
      "/api/manager/transactions?page=1000&size=100",
      "deep transaction page"
    );
    assert.equal(firstTransactionPage.data.total, TRANSACTION_COUNT);
    assert.equal(firstTransactionPage.data.rows.length, 100);
    assert.equal(lastTransactionPage.data.total, TRANSACTION_COUNT);
    assert.equal(lastTransactionPage.data.rows.length, 100);
    assert.equal(Number(firstTransactionPage.data.totals.eligible_purchases), Number(expected.eligible_purchases));
    assert.equal(Number(firstTransactionPage.data.totals.eligible_purchase_refunds), Number(expected.eligible_purchase_refunds));
    const firstTransactionIds = new Set(firstTransactionPage.data.rows.map((row) => Number(row.id)));
    assert.ok(lastTransactionPage.data.rows.every((row) => !firstTransactionIds.has(Number(row.id))),
      "first and last transaction pages must not overlap");

    const profile = await call(
      "/api/manager/customers/1?page=1&size=50",
      "customer profile and transaction history"
    );
    assert.equal(profile.data.customer.id, 1);
    assert.equal(profile.data.transactionTotal, TRANSACTIONS_PER_CUSTOMER);
    assert.equal(profile.data.transactions.length, TRANSACTIONS_PER_CUSTOMER);

    const integrity = await call("/api/manager/integrity", "full integrity scan");
    assert.equal(integrity.data.summary.customers_scanned, CUSTOMER_COUNT);
    assert.equal(integrity.data.summary.inconsistent_customer_count, 0);
    assert.equal(integrity.data.summary.invalid_transaction_count, 0);
    assert.equal(integrity.data.summary.potential_duplicate_phone_group_count, 0);
    assert.equal(integrity.data.summary.duplicate_reversal_reference_count, 0);

    // Capture representative execution plans for deep customer and ledger
    // pages. These diagnostics make index regressions visible in CI logs.
    const customerPlan = await client.query(
      "EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " +
      "SELECT c.id,c.full_name,c.phone,c.created_at,c.tier,c.points,c.total_spent_lyd,c.qr_status,a.last_activity " +
      "FROM customers c LEFT JOIN LATERAL " +
      "(SELECT MAX(created_at) AS last_activity FROM transactions WHERE customer_id=c.id) a ON TRUE " +
      "ORDER BY c.total_spent_lyd DESC NULLS LAST,c.id DESC LIMIT 50 OFFSET 9950"
    );
    const transactionPlan = await client.query(
      "EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " +
      "SELECT t.id,t.created_at,c.full_name AS customer_name,t.customer_id,t.tx_type,t.amount_lyd," +
      "t.points_delta,t.operation_id,t.reference_tx_id,t.note,original.tx_type AS original_tx_type " +
      "FROM transactions t JOIN customers c ON c.id=t.customer_id " +
      "LEFT JOIN transactions original ON original.id=t.reference_tx_id " +
      "ORDER BY t.created_at DESC,t.id DESC LIMIT 100 OFFSET 99900"
    );

    const heapAfter = process.memoryUsage().heapUsed;
    t.diagnostic("Fixture: " + CUSTOMER_COUNT.toLocaleString("en") + " customers, " +
      TRANSACTION_COUNT.toLocaleString("en") + " transactions (8 EARN, 1 REDEEM, 1 REFUND per customer).");
    t.diagnostic("Heap change during requests: " +
      ((heapAfter - heapBefore) / (1024 * 1024)).toFixed(2) + " MiB (informational; Node process heap, not browser heap).");
    for (const item of measurements) {
      t.diagnostic(item.label + ": " + item.elapsed.toFixed(1) + "ms, " +
        item.responseBytes.toLocaleString("en") + " response bytes");
    }
    t.diagnostic("Deep customer query plan: " +
      JSON.stringify(customerPlan.rows[0]["QUERY PLAN"]).slice(0, 1800));
    t.diagnostic("Deep transaction query plan: " +
      JSON.stringify(transactionPlan.rows[0]["QUERY PLAN"]).slice(0, 1800));
  } finally {
    await client.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE').catch(() => {});
    await client.end();
  }
});
