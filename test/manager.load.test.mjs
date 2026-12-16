import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";

const databaseUrl = process.env.TEST_DATABASE_URL;
const CUSTOMER_COUNT = 10_000;
const TRANSACTION_COUNT = 100_000;
const FROM = "2026-11-16";
const TO = "2026-12-15";
const MAX_ENDPOINT_MS = 15_000;

test("manager APIs remain correct and responsive with 10,000 customers and 100,000 transactions", {
  skip: !databaseUrl,
  timeout: 180_000,
}, async (t) => {
  const client = new pg.Client({ connectionString: databaseUrl });
  const schema = "manager_load_" + randomUUID().replace(/-/g, "");
  const token = "d".repeat(64);
  await client.connect();

  try {
    await client.query("CREATE SCHEMA \"" + schema + "\"");
    await client.query('SET search_path TO "' + schema + '"');
    const { readFile } = await import("node:fs/promises");
    const canonical = await readFile(new URL("../schema.sql", import.meta.url), "utf8");
    await client.query(canonical);

    // Generate deterministic, isolated test data in set-based SQL.
    await client.query(
      `INSERT INTO customers(full_name,phone,points,total_spent_lyd,tier,created_at)
       SELECT
         'Load Customer ' || g,
         '091' || LPAD(g::text,7,'0'),
         100,
         100.00,
         'برونزي',
         TIMESTAMPTZ '2026-11-16 10:00:00+00' + ((g % 30) * INTERVAL '1 day')
       FROM generate_series(1,$1) AS g`,
      [CUSTOMER_COUNT]
    );

    await client.query(
      `INSERT INTO transactions(customer_id,tx_type,amount_lyd,points_delta,note,created_at)
       SELECT
         ((g - 1) % $1) + 1,
         'EARN',
         10.00,
         10,
         'Synthetic load-test purchase',
         TIMESTAMPTZ '2026-11-16 12:00:00+00' + ((g % 30) * INTERVAL '1 day')
       FROM generate_series(1,$2) AS g`,
      [CUSTOMER_COUNT,TRANSACTION_COUNT]
    );

    await client.query(
      "INSERT INTO manager_sessions(token_hash,expires_at) VALUES ($1,NOW()+INTERVAL '1 hour')",
      [await (await import("../src/auth.js")).sha256Hex(token)]
    );

    const sql = async (statement, params = []) => (await client.query(statement, params)).rows;
    const deps = {
      sql,
      env: { BUSINESS_TZ: "UTC" },
      json: (data, status = 200) => new Response(JSON.stringify(data), { status }),
    };
    const cookie = { headers: { Cookie: "nafaes_mgr_sid=" + token } };
    const call = async (path, label) => {
      const started = performance.now();
      const response = await (await import("../src/manager.js")).handleManager(
        new Request("https://shop.test" + path, cookie),
        deps
      );
      const elapsed = performance.now() - started;
      assert.equal(response.status, 200, label + " should return HTTP 200");
      assert.ok(elapsed < MAX_ENDPOINT_MS,
        label + " exceeded " + MAX_ENDPOINT_MS + "ms (" + elapsed.toFixed(1) + "ms)");
      return { data: await response.json(), elapsed };
    };

    const overview = await call(
      "/api/manager/overview?from=" + FROM + "&to=" + TO,
      "manager overview"
    );
    assert.equal(Number(overview.data.customers), CUSTOMER_COUNT);
    assert.equal(Number(overview.data.gross_purchase_value), TRANSACTION_COUNT * 10);
    assert.equal(Number(overview.data.purchase_count), TRANSACTION_COUNT);

    const analytics = await call(
      "/api/manager/analytics?from=" + FROM + "&to=" + TO,
      "manager analytics"
    );
    assert.equal(analytics.data.rows.length, 30);
    assert.equal(
      analytics.data.rows.reduce((sum,row) => sum + Number(row.purchases),0),
      TRANSACTION_COUNT * 10
    );

    const customers = await call(
      "/api/manager/customers?page=100&size=100&sort=spent",
      "customer pagination and sorting"
    );
    assert.equal(customers.data.total, CUSTOMER_COUNT);
    assert.equal(customers.data.rows.length, 25); // API intentionally permits 10, 25, or 50 only.
    assert.ok(customers.data.rows.every((row) => row.full_name.startsWith("Load Customer ")));

    const transactions = await call(
      "/api/manager/transactions?page=100&size=100",
      "transaction ledger pagination"
    );
    assert.equal(transactions.data.total, TRANSACTION_COUNT);
    assert.equal(transactions.data.rows.length, 50); // API intentionally permits 25, 50, or 100 only.
    assert.equal(Number(transactions.data.totals.gross_purchases), TRANSACTION_COUNT * 10);

    const profile = await call(
      "/api/manager/customers/1",
      "customer profile and transaction history"
    );
    assert.equal(profile.data.customer.id, 1);
    assert.equal(profile.data.transactionTotal, TRANSACTION_COUNT / CUSTOMER_COUNT);
    assert.equal(profile.data.transactions.length, 10);

    // Capture the key execution plan for the unfiltered, newest-first ledger query.
    const plan = await client.query(
      "EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " +
      "SELECT id,created_at FROM transactions ORDER BY created_at DESC,id DESC LIMIT 50"
    );
    const planText = JSON.stringify(plan.rows[0]["QUERY PLAN"]);
    t.diagnostic("Ledger query plan: " + planText.slice(0, 1800));

    for (const [name,result] of [
      ["overview",overview],
      ["analytics",analytics],
      ["customers",customers],
      ["transactions",transactions],
      ["customer profile",profile],
    ]) {
      t.diagnostic(name + ": " + result.elapsed.toFixed(1) + "ms");
    }
    t.diagnostic("Fixture: " + CUSTOMER_COUNT.toLocaleString("en") +
      " customers, " + TRANSACTION_COUNT.toLocaleString("en") + " transactions.");
  } finally {
    await client.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE').catch(() => {});
    await client.end();
  }
});
