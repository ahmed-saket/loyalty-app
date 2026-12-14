import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "@neondatabase/serverless";

import {
  applyEarnTransaction,
  applyRedeemTransaction,
  applyRefundReversal,
} from "../src/loyalty.js";

const databaseUrl = process.env.TEST_DATABASE_URL;

test("PostgreSQL transaction locking, idempotency, rollback and refund integrity", {
  skip: !databaseUrl,
}, async () => {
  const pool = new Pool({ connectionString: databaseUrl });
  const schema = "loyalty_test_" + randomUUID().replace(/-/g, "");
  let admin;

  try {
    admin = await pool.connect();
    await admin.query('CREATE SCHEMA "' + schema + '"');
    await admin.query('SET search_path TO "' + schema + '"');
    await admin.query(`
      CREATE TABLE customers (
        id BIGSERIAL PRIMARY KEY,
        points INTEGER NOT NULL DEFAULT 0 CHECK (points >= 0),
        total_spent_lyd NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (total_spent_lyd >= 0),
        tier TEXT NOT NULL DEFAULT 'برونزي'
      );
      CREATE TABLE transactions (
        id BIGSERIAL PRIMARY KEY,
        customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
        tx_type TEXT NOT NULL CHECK (tx_type IN ('EARN','REDEEM','REFUND')),
        amount_lyd NUMERIC(14,2) NOT NULL CHECK (amount_lyd >= 0),
        points_delta INTEGER NOT NULL,
        note TEXT,
        reference_tx_id BIGINT REFERENCES transactions(id),
        operation_id TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX idx_it_operation_id
        ON transactions(operation_id) WHERE operation_id IS NOT NULL;
      CREATE UNIQUE INDEX idx_it_reference
        ON transactions(reference_tx_id) WHERE reference_tx_id IS NOT NULL;
    `);
    const seed = await admin.query(
      "INSERT INTO customers(points,total_spent_lyd,tier) VALUES (0,0,'برونزي') RETURNING id"
    );
    const customerId = Number(seed.rows[0].id);
    admin.release();
    admin = null;

    const txRunner = async (fn) => {
      const client = await pool.connect();
      try {
        await client.query('SET search_path TO "' + schema + '"');
        await client.query("BEGIN");
        const result = await fn((sql, params) => client.query(sql, params));
        await client.query("COMMIT");
        return result;
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    };

    const earnId = randomUUID();
    const earnPayload = {
      customerId, amountLyd: "100.00", pointsPerLyd: "1", multiplier: 1,
      note: "integration earn", operationId: earnId,
    };
    const duplicateEarn = await Promise.all([
      applyEarnTransaction(txRunner, earnPayload),
      applyEarnTransaction(txRunner, earnPayload),
    ]);
    assert.equal(duplicateEarn.filter((x) => x.duplicate).length, 1);

    const earnRows = await pool.connect();
    try {
      await earnRows.query('SET search_path TO "' + schema + '"');
      const rows = await earnRows.query("SELECT COUNT(*)::int AS n FROM transactions WHERE operation_id=$1", [earnId]);
      assert.equal(rows.rows[0].n, 1);
    } finally {
      earnRows.release();
    }

    const redemption = await Promise.allSettled([
      applyRedeemTransaction(txRunner, {
        customerId, pointsToRedeem: 80, lydPerPoint: "0.10",
        note: "integration redemption one", operationId: randomUUID(),
      }),
      applyRedeemTransaction(txRunner, {
        customerId, pointsToRedeem: 80, lydPerPoint: "0.10",
        note: "integration redemption two", operationId: randomUUID(),
      }),
    ]);
    assert.equal(redemption.filter((x) => x.status === "fulfilled").length, 1);
    assert.equal(redemption.filter((x) => x.status === "rejected").length, 1);

    const successfulRedemption = redemption.find((x) => x.status === "fulfilled").value.transaction;
    await assert.rejects(
      () => applyRefundReversal(txRunner, { customerId, transactionId: duplicateEarn[0].transaction.id }),
      (err) => err.status === 409
    );

    const afterRejectedRefund = await pool.connect();
    try {
      await afterRejectedRefund.query('SET search_path TO "' + schema + '"');
      const row = await afterRejectedRefund.query("SELECT points,total_spent_lyd FROM customers WHERE id=$1", [customerId]);
      assert.equal(Number(row.rows[0].points), 20);
      assert.equal(Number(row.rows[0].total_spent_lyd), 100);
      const refunds = await afterRejectedRefund.query("SELECT COUNT(*)::int AS n FROM transactions WHERE tx_type='REFUND'");
      assert.equal(refunds.rows[0].n, 0);
    } finally {
      afterRejectedRefund.release();
    }

    await applyRefundReversal(txRunner, { customerId, transactionId: successfulRedemption.id });
    const finalClient = await pool.connect();
    try {
      await finalClient.query('SET search_path TO "' + schema + '"');
      const final = await finalClient.query(
        "SELECT c.points,c.total_spent_lyd,COALESCE(SUM(t.points_delta),0) AS ledger_points " +
        "FROM customers c LEFT JOIN transactions t ON t.customer_id=c.id " +
        "WHERE c.id=$1 GROUP BY c.id",
        [customerId]
      );
      assert.equal(Number(final.rows[0].points), 100);
      assert.equal(Number(final.rows[0].ledger_points), 100);
      assert.equal(Number(final.rows[0].total_spent_lyd), 100);
    } finally {
      finalClient.release();
    }
  } finally {
    if (admin) admin.release();
    const cleanup = await pool.connect();
    try {
      await cleanup.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE');
    } finally {
      cleanup.release();
      await pool.end();
    }
  }
});
