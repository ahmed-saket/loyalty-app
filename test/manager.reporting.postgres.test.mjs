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


test("migration 005 is repeatable, preserves old rows, and permits zero-point voucher-paid invoice refunds", {
  skip: !databaseUrl,
}, async () => {
  const client = new pg.Client({ connectionString: databaseUrl });
  const schema = "loyalty_2027_migration_" + randomUUID().replace(/-/g, "");
  await client.connect();
  try {
    await client.query('CREATE SCHEMA "' + schema + '"');
    await client.query('SET search_path TO "' + schema + '"');
    const canonical = await readFile(new URL("../schema.sql", import.meta.url), "utf8");
    const reportingMarker = "-- Manager reporting indexes and explicit export audit trail.";
    const markerIndex = canonical.indexOf(reportingMarker);
    assert.ok(markerIndex > 0);
    await client.query(canonical.slice(0, markerIndex));

    const customer = await client.query(
      "INSERT INTO customers(full_name,phone,points,total_spent_lyd,tier) " +
      "VALUES ('Legacy ledger','0910000010',0,0,'برونزي') RETURNING id"
    );
    const customerId = Number(customer.rows[0].id);
    const oldTx = await client.query(
      "INSERT INTO transactions(customer_id,tx_type,amount_lyd,points_delta,note) " +
      "VALUES ($1,'EARN',5,1,'Historical earning') RETURNING id",
      [customerId]
    );

    const migration004 = await readFile(new URL("../migrations/004_manager_reporting.sql", import.meta.url), "utf8");
    await client.query(migration004);
    const migration005 = await readFile(new URL("../migrations/005_full_loyalty_requirements.sql", import.meta.url), "utf8");
    await client.query(migration005);
    await client.query(migration005);

    const preserved = await client.query(
      "SELECT c.points,c.total_spent_lyd,t.id AS old_transaction_id,t.points_delta " +
      "FROM customers c JOIN transactions t ON t.customer_id=c.id WHERE c.id=$1",
      [customerId]
    );
    assert.equal(Number(preserved.rows[0].points),0);
    assert.equal(Number(preserved.rows[0].total_spent_lyd),0);
    assert.equal(Number(preserved.rows[0].old_transaction_id),Number(oldTx.rows[0].id));
    assert.equal(Number(preserved.rows[0].points_delta),1);

    const bonus = await client.query(
      "INSERT INTO transactions(customer_id,tx_type,amount_lyd,points_delta,note) " +
      "VALUES ($1,'BONUS',0,25,'January 2027 registration gift') RETURNING id",
      [customerId]
    );
    const invoice = await client.query(
      "INSERT INTO sales_invoices(invoice_number,operation_id,customer_id,subtotal_lyd,discount_lyd," +
      "voucher_discount_lyd,eligible_purchase_lyd,amount_due_lyd,amount_collected_lyd,payment_method) " +
      "VALUES ('ND-TEST-1',$2,$1,40,0,40,0,0,0,'CASH') RETURNING id",
      [customerId,randomUUID()]
    );
    const zeroEarn = await client.query(
      "INSERT INTO transactions(customer_id,tx_type,amount_lyd,points_delta,note,invoice_id) " +
      "VALUES ($1,'EARN',0,0,'Fully voucher paid invoice',$2) RETURNING id",
      [customerId,invoice.rows[0].id]
    );
    await client.query(
      "INSERT INTO transactions(customer_id,tx_type,amount_lyd,points_delta,note,reference_tx_id,invoice_id) " +
      "VALUES ($1,'REFUND',0,0,'Reverse fully voucher paid invoice',$2,$3)",
      [customerId,zeroEarn.rows[0].id,invoice.rows[0].id]
    );

    const constraints = await client.query(
      "SELECT COUNT(*)::int AS count FROM information_schema.columns " +
      "WHERE table_schema=$1 AND table_name='customers' AND column_name='customer_pin_hash'",
      [schema]
    );
    assert.equal(constraints.rows[0].count,1);
    const tables = await client.query(
      "SELECT COUNT(*)::int AS count FROM information_schema.tables WHERE table_schema=$1 " +
      "AND table_name IN ('vouchers','voucher_events','voucher_applications','sales_invoices','invoice_payments'," +
      "'invoice_refunds','customer_sessions','customer_pin_attempts','customer_pin_enrollments','customer_pin_audit')",
      [schema]
    );
    assert.equal(tables.rows[0].count,10);
    assert.ok(Number(bonus.rows[0].id)>0);
  } finally {
    await client.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE').catch(() => {});
    await client.end();
  }
});

test("overview classifies purchase refunds and redemption reversals by original transaction", {
  skip: !databaseUrl,
}, async () => {
  const { handleManager } = await import("../src/manager.js");
  const { sha256Hex } = await import("../src/auth.js");
  const client = new pg.Client({ connectionString: databaseUrl });
  const schema = "manager_kpi_" + randomUUID().replace(/-/g, "");
  const token = "b".repeat(64);
  await client.connect();
  try {
    await client.query("CREATE SCHEMA \"" + schema + "\"");
    await client.query('SET search_path TO "' + schema + '"');
    const canonical = await readFile(new URL("../schema.sql", import.meta.url), "utf8");
    await client.query(canonical);

    const customer = await client.query(
      "INSERT INTO customers(full_name,phone,points,total_spent_lyd,tier,created_at) " +
      "VALUES ('KPI Example','0910000001',150,50,'برونزي','2026-12-14T22:00:00Z') RETURNING id"
    );
    const customerId = Number(customer.rows[0].id);
    const insert = async (type, amount, points, referenceId = null, at = "2026-12-15T10:00:00Z") => {
      const result = await client.query(
        "INSERT INTO transactions(customer_id,tx_type,amount_lyd,points_delta,reference_tx_id,created_at) " +
        "VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
        [customerId,type,amount,points,referenceId,at]
      );
      return Number(result.rows[0].id);
    };

    const earnedRefundOriginal = await insert("EARN","100.00",200,null,"2026-12-14T22:00:00Z");
    await insert("REFUND","100.00",-200,earnedRefundOriginal,"2026-12-14T22:05:00Z");
    await insert("EARN","50.00",150,null,"2026-12-15T21:59:59.999Z");
    const redemptionOriginal = await insert("REDEEM","6.00",-60,null,"2026-12-15T21:59:59.999Z");
    await insert("REFUND","6.00",60,redemptionOriginal,"2026-12-15T21:59:59.999Z");

    const nextDay = await client.query(
      "INSERT INTO customers(full_name,phone,points,total_spent_lyd,tier,created_at) " +
      "VALUES ('Next Day','0910000002',99,99,'برونزي','2026-12-15T22:00:00Z') RETURNING id"
    );
    await client.query(
      "INSERT INTO transactions(customer_id,tx_type,amount_lyd,points_delta,created_at) " +
      "VALUES ($1,'EARN',99,99,'2026-12-15T22:00:00Z')",
      [Number(nextDay.rows[0].id)]
    );

    await client.query(
      "INSERT INTO manager_sessions(token_hash,expires_at) VALUES ($1,NOW()+INTERVAL '1 hour')",
      [await sha256Hex(token)]
    );
    const sql = async (statement, params = []) => (await client.query(statement, params)).rows;
    const deps = {
      sql,
      env: { BUSINESS_TZ: "Africa/Tripoli" },
      json: (data, status = 200) => new Response(JSON.stringify(data), { status }),
    };
    const request = new Request(
      "https://shop.test/api/manager/overview?from=2026-12-15&to=2026-12-15",
      { headers: { Cookie: "nafaes_mgr_sid=" + token } }
    );
    const response = await handleManager(request,deps);
    assert.equal(response.status,200);
    const report = await response.json();

    assert.equal(Number(report.eligible_purchase_value),150);
    assert.equal(Number(report.eligible_purchase_refunds),100);
    assert.equal(Number(report.net_eligible_purchase_value),50);
    assert.equal(Number(report.gross_amount_collected),0);
    assert.equal(Number(report.amount_collected_refunded),0);
    assert.equal(Number(report.actual_net_sales),0);
    assert.equal(Number(report.registration_bonus_points),0);
    assert.equal(Number(report.purchase_count),2);
    assert.equal(Number(report.purchase_refund_count),1);
    assert.equal(Number(report.average_eligible_purchase_value),75);
    assert.equal(Number(report.gross_redemption_value),6);
    assert.equal(Number(report.reversed_redemption_value),6);
    assert.equal(Number(report.net_redemption_value),0);
    assert.equal(Number(report.points_earned),350);
    assert.equal(Number(report.points_redeemed),60);
    assert.equal(Number(report.points_restored),60);
    assert.equal(Number(report.points_earned_reversed),200);
    assert.equal(Number(report.net_points_movement),150);
    assert.equal(Number(report.buyers),1);
    assert.equal(Number(report.repeat_customers),1);
    assert.equal(Number(report.new_customers),1);
    assert.equal(Number(report.customers),2);
    assert.equal(Number(report.points_held),249);
    assert.equal(Number(report.avg_lifetime),74.5);
    assert.equal(Number(report.bronze),2);

    const analyticsRequest = new Request(
      "https://shop.test/api/manager/analytics?from=2026-12-15&to=2026-12-15",
      { headers: { Cookie: "nafaes_mgr_sid=" + token } }
    );
    const analyticsResponse = await handleManager(analyticsRequest,deps);
    assert.equal(analyticsResponse.status,200);
    const analytics = await analyticsResponse.json();
    assert.equal(analytics.rows.length,1);
    assert.equal(analytics.rows[0].day,"2026-12-15");
    assert.equal(Number(analytics.rows[0].purchases),150);
    assert.equal(Number(analytics.rows[0].eligible_purchase_refunds),100);
    assert.equal(Number(analytics.rows[0].eligible_purchase_refunds),Number(report.eligible_purchase_refunds));
    assert.equal(Number(analytics.rows[0].net_eligible_purchase_value),50);
    assert.equal(Number(analytics.rows[0].amount_collected),0);
    assert.equal(Number(analytics.rows[0].amount_collected_refunded),0);
    assert.equal(Number(analytics.rows[0].actual_net_sales),0);
    assert.equal(Number(analytics.rows[0].redemption_refunds),6);
    assert.equal(Number(analytics.rows[0].redemption_refunds),Number(report.reversed_redemption_value));
    assert.equal(Number(analytics.rows[0].registration_bonus_points),0);
    assert.equal(Number(analytics.rows[0].new_customers),1);

    // Ensure no undefined or NaN values appear anywhere in overview or analytics contracts.
    for (const [key, value] of Object.entries(report)) {
      assert.notEqual(value, undefined, "overview." + key + " must not be undefined");
      assert.equal(Number.isFinite(Number(value)), true, "overview." + key + " must be finite");
    }
    for (const [key, value] of Object.entries(analytics.rows[0])) {
      assert.notEqual(value, undefined, "analytics." + key + " must not be undefined");
      if (key !== "day") {
        assert.equal(Number.isFinite(Number(value)), true, "analytics." + key + " must be finite");
      }
    }

    // Verify CSV, XLSX, and PDF exports report identical financial figures and record audit events.
    for (const format of ["csv", "xlsx", "pdf"]) {
      const exportRes = await handleManager(
        new Request(
          "https://shop.test/api/manager/export/financial?from=2026-12-15&to=2026-12-15&format=" + format,
          { headers: { Cookie: "nafaes_mgr_sid=" + token } }
        ),
        {
          ...deps,
          csv: (body, name) => new Response(body, {
            headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="' + name + '"' },
          }),
        }
      );
      assert.equal(exportRes.status, 200, "financial export " + format);
      if (format === "pdf") {
        const pdfPayload = await exportRes.json();
        assert.equal(Number(pdfPayload.rows[0][6]), Number(report.eligible_purchase_value));
        assert.equal(Number(pdfPayload.rows[0][7]), Number(report.eligible_purchase_refunds));
        assert.equal(Number(pdfPayload.rows[0][8]), Number(report.net_eligible_purchase_value));
        assert.equal(Number(pdfPayload.rows[0][11]), Number(report.actual_net_sales));
      } else if (format === "csv") {
        const csvText = await exportRes.text();
        assert.ok(csvText.includes('"150.00"'));
        assert.ok(csvText.includes('"100.00"'));
        assert.ok(csvText.includes('"50.00"'));
      } else {
        const bytes = await exportRes.arrayBuffer();
        assert.ok(bytes.byteLength > 0);
      }
    }
    const auditRows = await client.query(
      "SELECT export_format FROM manager_audit_events WHERE event_type='REPORT_EXPORT' AND report_type='financial' ORDER BY id"
    );
    assert.deepEqual(auditRows.rows.map((r) => r.export_format), ["CSV", "XLSX", "PDF"]);
  } finally {
    await client.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE').catch(() => {});
    await client.end();
  }
});


test("transaction ledger applies one-sided date filters and returns refund references from PostgreSQL", async () => {
  const { handleManager } = await import("../src/manager.js");
  const { sha256Hex } = await import("../src/auth.js");
  const client = new pg.Client({ connectionString: databaseUrl });
  const schema = "manager_ledger_" + randomUUID().replace(/-/g, "");
  const token = "c".repeat(64);
  await client.connect();
  try {
    await client.query("CREATE SCHEMA \"" + schema + "\"");
    await client.query('SET search_path TO "' + schema + '"');
    const canonical = await readFile(new URL("../schema.sql", import.meta.url), "utf8");
    await client.query(canonical);

    const customer = await client.query(
      "INSERT INTO customers(full_name,phone,points,total_spent_lyd,tier) " +
      "VALUES ('Ledger Example','0910000099',70,70,'برونزي') RETURNING id"
    );
    const customerId = Number(customer.rows[0].id);
    const insert = async (type, amount, points, at, referenceId = null) => {
      const result = await client.query(
        "INSERT INTO transactions(customer_id,tx_type,amount_lyd,points_delta,reference_tx_id,created_at) " +
        "VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
        [customerId,type,amount,points,referenceId,at]
      );
      return Number(result.rows[0].id);
    };

    await insert("EARN","20.00",20,"2026-12-14T23:59:59.999Z");
    const originalId = await insert("EARN","15.00",15,"2026-12-15T00:00:00.000Z");
    await insert("REFUND","15.00",-15,"2026-12-15T01:00:00.000Z",originalId);
    await insert("EARN","50.00",50,"2026-12-16T00:00:00.000Z");

    await client.query(
      "INSERT INTO manager_sessions(token_hash,expires_at) VALUES ($1,NOW()+INTERVAL '1 hour')",
      [await sha256Hex(token)]
    );
    const sql = async (statement, params = []) => (await client.query(statement, params)).rows;
    const deps = {
      sql,
      env: { BUSINESS_TZ: "UTC" },
      json: (data, status = 200) => new Response(JSON.stringify(data), { status }),
    };
    const request = (params) => new Request(
      "https://shop.test/api/manager/transactions?" + params,
      { headers: { Cookie: "nafaes_mgr_sid=" + token } }
    );

    const fromResponse = await handleManager(request("from=2026-12-15"),deps);
    assert.equal(fromResponse.status,200);
    const fromReport = await fromResponse.json();
    assert.equal(fromReport.total,3);
    assert.deepEqual(fromReport.rows.map((row) => Number(row.id)), [
      (await client.query("SELECT id FROM transactions WHERE created_at='2026-12-16T00:00:00Z'")).rows[0].id,
      (await client.query("SELECT id FROM transactions WHERE tx_type='REFUND'")).rows[0].id,
      originalId,
    ]);
    assert.equal(fromReport.rows[1].original_tx_type,"EARN");
    assert.equal(Number(fromReport.totals.eligible_purchases),65);
    assert.equal(Number(fromReport.totals.eligible_purchase_refunds),15);

    const toResponse = await handleManager(request("to=2026-12-15"),deps);
    assert.equal(toResponse.status,200);
    const toReport = await toResponse.json();
    assert.equal(toReport.total,3);
    assert.equal(toReport.rows.some((row) => row.tx_type === "EARN" && Number(row.amount_lyd) === 20),true);
    assert.equal(toReport.rows.some((row) => row.tx_type === "EARN" && Number(row.amount_lyd) === 50),false);
    assert.equal(Number(toReport.totals.eligible_purchases),35);
    assert.equal(Number(toReport.totals.eligible_purchase_refunds),15);

    const refundOnly = await handleManager(request("original_transaction_id=" + originalId),deps);
    assert.equal(refundOnly.status,200);
    const refundReport = await refundOnly.json();
    assert.equal(refundReport.total,1);
    assert.equal(refundReport.rows[0].tx_type,"REFUND");
    assert.equal(refundReport.rows[0].reference_tx_id,originalId);
    assert.equal(refundReport.rows[0].original_tx_type,"EARN");
  } finally {
    await client.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE').catch(() => {});
    await client.end();
  }
});
