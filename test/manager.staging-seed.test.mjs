import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

const databaseUrl = process.env.TEST_DATABASE_URL;

test("staging seed and cleanup SQL create and remove 10k customers and 100k valid ledger rows in an isolated schema", {
  skip: !databaseUrl,
  timeout: 240_000,
}, async (t) => {
  const client = new pg.Client({ connectionString: databaseUrl });
  const schema = "manager_seed_" + randomUUID().replace(/-/g, "");
  await client.connect();

  try {
    const database = await client.query("SELECT current_database() AS name");
    const databaseName = database.rows[0].name;
    const quotedSchema = '"' + schema + '"';

    await client.query("CREATE SCHEMA " + quotedSchema);
    await client.query("SET search_path TO " + quotedSchema);
    await client.query("SET TIME ZONE 'UTC'");

    const canonical = await readFile(new URL("../schema.sql", import.meta.url), "utf8");
    await client.query(canonical);

    const seedTemplate = await readFile(new URL("../scripts/seed-manager-load.sql", import.meta.url), "utf8");
    assert.ok(seedTemplate.includes("__EXPECTED_STAGING_DATABASE__"));
    const seedSql = seedTemplate
      .replaceAll("__EXPECTED_STAGING_DATABASE__", databaseName.replace(/'/g, "''"))
      .replace(/\bpublic\./g, quotedSchema + ".");
    await client.query(seedSql);

    const run = await client.query(
      "SELECT run_id::text,status,customer_count,transaction_count,from_date::text,to_date::text " +
      "FROM manager_load_test_runs WHERE status='SEEDED'"
    );
    assert.equal(run.rows.length, 1);
    assert.equal(Number(run.rows[0].customer_count), 10000);
    assert.equal(Number(run.rows[0].transaction_count), 100000);
    assert.match(run.rows[0].run_id, /^[0-9a-f-]{36}$/i);

    const counts = await client.query(
      "SELECT tx_type,count(*)::int AS count FROM transactions GROUP BY tx_type"
    );
    const byType = Object.fromEntries(counts.rows.map((row) => [row.tx_type, Number(row.count)]));
    assert.equal(byType.EARN, 80000);
    assert.equal(byType.REDEEM, 10000);
    assert.equal(byType.REFUND, 10000);

    const integrity = await client.query(
      `WITH ledger AS (
         SELECT c.id,c.points,c.total_spent_lyd,c.tier,
           COALESCE(SUM(t.points_delta),0)::int AS expected_points,
           (COALESCE(SUM(t.amount_lyd) FILTER (WHERE t.tx_type='EARN'),0)
             - COALESCE(SUM(original.amount_lyd) FILTER (WHERE t.tx_type='REFUND' AND original.tx_type='EARN'),0))::numeric(14,2) AS expected_spending
         FROM customers c
         LEFT JOIN transactions t ON t.customer_id=c.id
         LEFT JOIN transactions original ON original.id=t.reference_tx_id
         GROUP BY c.id,c.points,c.total_spent_lyd,c.tier
       )
       SELECT count(*)::int AS inconsistent
       FROM ledger
       WHERE points<>expected_points
          OR ROUND(total_spent_lyd-expected_spending,2)<>0
          OR tier<>CASE WHEN expected_points>=1000 THEN 'ذهبي'
                        WHEN expected_points>=300 THEN 'فضي'
                        ELSE 'برونزي' END`
    );
    assert.equal(integrity.rows[0].inconsistent, 0);

    const cleanupTemplate = await readFile(new URL("../scripts/cleanup-manager-load.sql", import.meta.url), "utf8");
    const cleanupSql = cleanupTemplate
      .replaceAll("__EXPECTED_STAGING_DATABASE__", databaseName.replace(/'/g, "''"))
      .replaceAll("__LOAD_TEST_RUN_ID__", run.rows[0].run_id)
      .replace(/\bpublic\./g, quotedSchema + ".");
    await client.query(cleanupSql);

    const remaining = await client.query(
      "SELECT (SELECT count(*)::int FROM customers) AS customers, " +
      "(SELECT count(*)::int FROM transactions) AS transactions, " +
      "(SELECT count(*)::int FROM manager_load_test_runs) AS runs"
    );
    assert.deepEqual(remaining.rows[0], { customers: 0, transactions: 0, runs: 0 });
    t.diagnostic("Seeded and cleaned 10,000 customers and 100,000 valid transaction rows inside schema " + schema + ".");
  } finally {
    await client.query("DROP SCHEMA IF EXISTS " + '"' + schema + '"' + " CASCADE").catch(() => {});
    await client.end();
  }
});
