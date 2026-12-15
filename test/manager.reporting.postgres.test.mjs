import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

const databaseUrl = process.env.TEST_DATABASE_URL;

test("migration 004 is repeatable and preserves the existing customer and transaction ledger", {
  skip: !databaseUrl,
}, async () => {
  const client = new pg.Client({ connectionString: databaseUrl });
  const schema = "manager_reporting_" + randomUUID().replace(/-/g, "");
  await client.connect();
  try {
    await client.query("CREATE SCHEMA \"" + schema + "\"");
    await client.query('SET search_path TO "' + schema + '"');

    const canonical = await readFile(new URL("../schema.sql", import.meta.url), "utf8");
    const reportingMarker = "-- Manager reporting indexes and explicit export audit trail.";
    const markerIndex = canonical.indexOf(reportingMarker);
    assert.ok(markerIndex > 0, "schema.sql must contain the reporting section");
    await client.query(canonical.slice(0, markerIndex));

    const customer = await client.query(
      "INSERT INTO customers(full_name,phone,points,total_spent_lyd,tier) VALUES ('Migration test','0910000000',10,10,'برونزي') RETURNING id"
    );
    const customerId = Number(customer.rows[0].id);
    await client.query(
      "INSERT INTO transactions(customer_id,tx_type,amount_lyd,points_delta,note) VALUES ($1,'EARN',10,10,'preserve me')",
      [customerId]
    );

    const migration = await readFile(new URL("../migrations/004_manager_reporting.sql", import.meta.url), "utf8");
    await client.query(migration);
    await client.query(migration);

    const preserved = await client.query(
      "SELECT (SELECT COUNT(*)::int FROM customers) AS customers, " +
      "(SELECT COUNT(*)::int FROM transactions) AS transactions, " +
      "(SELECT SUM(points_delta)::int FROM transactions) AS ledger_points"
    );
    assert.deepEqual(preserved.rows[0], { customers: 1, transactions: 1, ledger_points: 10 });

    const objects = await client.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema=$1 AND table_name='manager_audit_events'",
      [schema]
    );
    assert.equal(objects.rows.length, 1);

    const indexes = await client.query(
      "SELECT indexname FROM pg_indexes WHERE schemaname=$1",
      [schema]
    );
    const indexNames = new Set(indexes.rows.map((row) => row.indexname));
    for (const name of [
      "idx_customers_created_at_id",
      "idx_customers_total_spent_id",
      "idx_customers_points_id",
      "idx_transactions_type_created_at_id",
      "idx_transactions_customer_created_at_id",
      "idx_manager_audit_events_created_at",
    ]) {
      assert.ok(indexNames.has(name), "missing reporting index: " + name);
    }

    await client.query(
      "INSERT INTO manager_audit_events(event_type,report_type,filter_summary,row_count) VALUES ('CSV_EXPORT','customers','{\"has_search\":false}'::jsonb,1)"
    );
    const audit = await client.query(
      "SELECT event_type,report_type,row_count FROM manager_audit_events"
    );
    assert.deepEqual(audit.rows, [{ event_type: "CSV_EXPORT", report_type: "customers", row_count: 1 }]);
  } finally {
    await client.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE').catch(() => {});
    await client.end();
  }
});
