import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { readFile } from "node:fs/promises";

import {
  applyEarnTransaction,
  applyRedeemTransaction,
  applyRefundReversal,
} from "../src/loyalty.js";
import { isValidVapidSubject, runScheduledEngagement } from "../src/engagement.js";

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


test("Migration 003 converts money, removes OTP, protects history and validates refunds", {
  skip: !databaseUrl,
}, async () => {
  const pool = new Pool({ connectionString: databaseUrl });
  const schema = "loyalty_migration_" + randomUUID().replace(/-/g, "");
  const client = await pool.connect();

  try {
    await client.query('CREATE SCHEMA "' + schema + '"');
    await client.query('SET search_path TO "' + schema + '"');

    const legacySchema = [
      "CREATE TABLE customers (",
      "  id SERIAL PRIMARY KEY,",
      "  full_name TEXT NOT NULL,",
      "  phone TEXT UNIQUE NOT NULL,",
      "  email TEXT,",
      "  date_of_birth TEXT,",
      "  terms_accepted_at TIMESTAMPTZ,",
      "  points INTEGER NOT NULL DEFAULT 0,",
      "  total_spent_lyd DOUBLE PRECISION NOT NULL DEFAULT 0,",
      "  tier TEXT NOT NULL DEFAULT 'برونزي',",
      "  qr_token TEXT UNIQUE,",
      "  qr_status TEXT NOT NULL DEFAULT 'ACTIVE',",
      "  qr_created_at TIMESTAMPTZ,",
      "  qr_revoked_at TIMESTAMPTZ,",
      "  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()",
      ");",
      "CREATE TABLE transactions (",
      "  id SERIAL PRIMARY KEY,",
      "  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,",
      "  tx_type TEXT NOT NULL CONSTRAINT transactions_tx_type_check CHECK (tx_type IN ('EARN','REDEEM','REFUND')),",
      "  amount_lyd DOUBLE PRECISION NOT NULL DEFAULT 0,",
      "  points_delta INTEGER NOT NULL,",
      "  note TEXT,",
      "  reference_tx_id INTEGER REFERENCES transactions(id),",
      "  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()",
      ");",
      "CREATE UNIQUE INDEX idx_transactions_unique_reversal ON transactions(reference_tx_id) WHERE reference_tx_id IS NOT NULL;",
      "CREATE TABLE customer_qr_history (",
      "  id SERIAL PRIMARY KEY,",
      "  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,",
      "  qr_token TEXT NOT NULL,",
      "  action TEXT NOT NULL,",
      "  actor_role TEXT NOT NULL,",
      "  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()",
      ");",
      "CREATE TABLE phone_otp_challenges (",
      "  phone TEXT PRIMARY KEY,",
      "  otp_code TEXT NOT NULL,",
      "  expires_at TIMESTAMPTZ NOT NULL,",
      "  verified BOOLEAN NOT NULL DEFAULT FALSE,",
      "  attempts INTEGER NOT NULL DEFAULT 0",
      ");"
    ].join("\n");

    await client.query(legacySchema);
    const customer1 = await client.query(
      "INSERT INTO customers(full_name,phone,points,total_spent_lyd,tier) " +
      "VALUES ('Legacy One','0911111111',100,100.125,'برونزي') RETURNING id"
    );
    const customer2 = await client.query(
      "INSERT INTO customers(full_name,phone,points,total_spent_lyd,tier) " +
      "VALUES ('Legacy Two','0922222222',0,0,'برونزي') RETURNING id"
    );
    const customerId = Number(customer1.rows[0].id);
    const otherCustomerId = Number(customer2.rows[0].id);

    const earn = await client.query(
      "INSERT INTO transactions(customer_id,tx_type,amount_lyd,points_delta,note) " +
      "VALUES ($1,'EARN',100.125,100,'legacy earn') RETURNING id",
      [customerId]
    );
    const earnId = Number(earn.rows[0].id);
    const redeem = await client.query(
      "INSERT INTO transactions(customer_id,tx_type,amount_lyd,points_delta,note) " +
      "VALUES ($1,'REDEEM',10.125,-10,'legacy redeem') RETURNING id",
      [customerId]
    );
    await client.query(
      "INSERT INTO transactions(customer_id,tx_type,amount_lyd,points_delta,note,reference_tx_id) " +
      "VALUES ($1,'REFUND',10.125,10,'legacy refund',$2)",
      [customerId, Number(redeem.rows[0].id)]
    );
    await client.query(
      "INSERT INTO customer_qr_history(customer_id,qr_token,action,actor_role) " +
      "VALUES ($1,'legacy_qr_token','CREATED','SYSTEM')",
      [customerId]
    );
    await client.query(
      "INSERT INTO phone_otp_challenges(phone,otp_code,expires_at) VALUES ('0911111111','123456',NOW()+INTERVAL '5 minutes')"
    );

    const before = await client.query(
      "SELECT (SELECT COUNT(*) FROM customers)::int AS customers, " +
      "(SELECT COUNT(*) FROM transactions)::int AS transactions, " +
      "(SELECT COUNT(*) FROM customer_qr_history)::int AS qr_history"
    );

    const migrationSql = await readFile(
      new URL("../migrations/003_integrity_otp_removal.sql", import.meta.url),
      "utf8"
    );
    await client.query(migrationSql);

    const moneyTypes = await client.query(
      "SELECT table_name,data_type,numeric_precision,numeric_scale " +
      "FROM information_schema.columns " +
      "WHERE table_schema=$1 AND " +
      "((table_name='customers' AND column_name='total_spent_lyd') OR " +
      "(table_name='transactions' AND column_name='amount_lyd'))",
      [schema]
    );
    assert.equal(moneyTypes.rows.length, 2);
    for (const column of moneyTypes.rows) {
      assert.equal(column.data_type, "numeric");
      assert.equal(Number(column.numeric_precision), 14);
      assert.equal(Number(column.numeric_scale), 2);
    }

    const otp = await client.query(
      "SELECT to_regclass($1) AS otp_table",
      [schema + ".phone_otp_challenges"]
    );
    assert.equal(otp.rows[0].otp_table, null);

    const after = await client.query(
      "SELECT (SELECT COUNT(*) FROM customers)::int AS customers, " +
      "(SELECT COUNT(*) FROM transactions)::int AS transactions, " +
      "(SELECT COUNT(*) FROM customer_qr_history)::int AS qr_history"
    );
    assert.deepEqual(after.rows[0], before.rows[0]);

    const rounded = await client.query(
      "SELECT total_spent_lyd FROM customers WHERE id=$1",
      [customerId]
    );
    assert.equal(Number(rounded.rows[0].total_spent_lyd), 100.13);

    const fkRules = await client.query(
      "SELECT conname,confdeltype FROM pg_constraint " +
      "WHERE contype='f' AND conrelid IN ('" + schema + ".transactions'::regclass," +
      "'" + schema + ".customer_qr_history'::regclass)"
    );
    const customerForeignKeys = fkRules.rows.filter((row) =>
      row.conname === "transactions_customer_id_fkey" ||
      row.conname === "customer_qr_history_customer_id_fkey"
    );
    assert.equal(customerForeignKeys.length, 2);
    assert.ok(customerForeignKeys.every((row) => row.confdeltype === "r"));

    await client.query(
      "INSERT INTO transactions(customer_id,tx_type,amount_lyd,points_delta,note,reference_tx_id) " +
      "VALUES ($1,'REFUND',100.13,-100,'valid post-migration refund',$2)",
      [customerId, earnId]
    );

    await assert.rejects(
      () => client.query(
        "INSERT INTO transactions(customer_id,tx_type,amount_lyd,points_delta,note,reference_tx_id) " +
        "VALUES ($1,'REFUND',100.13,-100,'duplicate refund',$2)",
        [customerId, earnId]
      ),
      (err) => err.code === "23505"
    );

    await assert.rejects(
      () => client.query(
        "INSERT INTO transactions(customer_id,tx_type,amount_lyd,points_delta,note,reference_tx_id) " +
        "VALUES ($1,'REFUND',100.13,-100,'wrong customer refund',$2)",
        [otherCustomerId, earnId]
      ),
      (err) => err.code === "23514"
    );

    await assert.rejects(
      () => client.query("DELETE FROM customers WHERE id=$1", [customerId]),
      (err) => err.code === "23503"
    );
  } finally {
    await client.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE').catch(() => {});
    client.release();
    await pool.end();
  }
});


test("Canonical schema.sql creates a clean PostgreSQL database schema", {
  skip: !databaseUrl,
}, async () => {
  const pool = new Pool({ connectionString: databaseUrl });
  const schema = "loyalty_schema_" + randomUUID().replace(/-/g, "");
  const client = await pool.connect();

  try {
    await client.query('CREATE SCHEMA "' + schema + '"');
    await client.query('SET search_path TO "' + schema + '"');
    const schemaSql = await readFile(new URL("../schema.sql", import.meta.url), "utf8");
    await client.query(schemaSql);

    const requiredTables = await client.query(
      "SELECT table_name FROM information_schema.tables " +
      "WHERE table_schema=$1 AND table_type='BASE TABLE' ORDER BY table_name",
      [schema]
    );
    const tableNames = requiredTables.rows.map((row) => row.table_name);
    for (const tableName of [
      "customers", "transactions", "customer_qr_history",
      "manager_sessions", "staff_security_config", "staff_sessions",
    ]) {
      assert.ok(tableNames.includes(tableName), "missing table: " + tableName);
    }

    const trigger = await client.query(
      "SELECT COUNT(DISTINCT trigger_name)::int AS count FROM information_schema.triggers " +
      "WHERE trigger_schema=$1 AND event_object_table='transactions' " +
      "AND trigger_name='trg_validate_loyalty_refund_reference'",
      [schema]
    );
    assert.equal(trigger.rows[0].count, 1);
  } finally {
    await client.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE').catch(() => {});
    client.release();
    await pool.end();
  }
});


test("scheduled campaign processing supports PostgreSQL BIGSERIAL IDs returned as strings", {
  skip: !databaseUrl,
}, async () => {
  const pool = new Pool({ connectionString: databaseUrl });
  const schema = "loyalty_engagement_" + randomUUID().replace(/-/g, "");
  const client = await pool.connect();

  try {
    await client.query('CREATE SCHEMA "' + schema + '"');
    await client.query('SET search_path TO "' + schema + '"');
    await client.query(`
      CREATE TABLE notification_settings (
        id INTEGER PRIMARY KEY,
        birthday_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        inactivity_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        campaigns_enabled BOOLEAN NOT NULL DEFAULT TRUE,
        business_time_zone TEXT NOT NULL DEFAULT 'Africa/Tripoli',
        inactivity_days INTEGER NOT NULL DEFAULT 30
      );
      INSERT INTO notification_settings(id,campaigns_enabled) VALUES (1,TRUE);

      CREATE TABLE customers (
        id SERIAL PRIMARY KEY
      );
      CREATE TABLE push_subscriptions (
        id BIGSERIAL PRIMARY KEY,
        customer_id INTEGER NOT NULL,
        endpoint TEXT NOT NULL,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        expiration_time TIMESTAMPTZ,
        revoked_at TIMESTAMPTZ,
        last_delivery_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE notification_campaigns (
        id BIGSERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        click_url TEXT NOT NULL DEFAULT '/',
        scheduled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        status TEXT NOT NULL DEFAULT 'SCHEDULED',
        last_customer_id INTEGER NOT NULL DEFAULT 0,
        recipient_count BIGINT NOT NULL DEFAULT 0,
        started_at TIMESTAMPTZ,
        completed_at TIMESTAMPTZ,
        claimed_at TIMESTAMPTZ,
        claim_token TEXT
      );
      CREATE TABLE notification_outbox (
        id BIGSERIAL PRIMARY KEY,
        customer_id INTEGER NOT NULL,
        subscription_id BIGINT NOT NULL,
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        click_url TEXT NOT NULL DEFAULT '/',
        campaign_id BIGINT,
        idempotency_key TEXT NOT NULL UNIQUE,
        related_transaction_id INTEGER,
        status TEXT NOT NULL DEFAULT 'PENDING',
        attempt_count INTEGER NOT NULL DEFAULT 0,
        next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        claimed_at TIMESTAMPTZ,
        last_error_category TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        sent_at TIMESTAMPTZ,
        accepted_at TIMESTAMPTZ
      );
      CREATE TABLE notification_delivery_attempts (
        id BIGSERIAL PRIMARY KEY,
        outbox_id BIGINT NOT NULL,
        subscription_id BIGINT NOT NULL,
        attempt_number INTEGER NOT NULL,
        push_response_status INTEGER,
        error_category TEXT,
        attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(outbox_id,attempt_number)
      );
    `);

    const customer = await client.query("INSERT INTO customers DEFAULT VALUES RETURNING id");
    const customerId = customer.rows[0].id;
    await client.query("INSERT INTO push_subscriptions(customer_id,endpoint,p256dh,auth) VALUES ($1,$2,$3,$4)", [customerId,"https://push.example.test/subscription/1","test-p256dh","test-auth"]);
    const campaign = await client.query(
      "INSERT INTO notification_campaigns(title,body,scheduled_at) VALUES ($1,$2,NOW()-INTERVAL '1 minute') RETURNING id",
      ["اختبار حملة", "رسالة اختبار"]
    );
    assert.equal(typeof campaign.rows[0].id, "string",
      "node-postgres must expose BIGSERIAL identifiers as strings in this test");

    const sql = async (statement, params = []) => (await client.query(statement, params)).rows;
    const result = await runScheduledEngagement(sql, {});
    assert.deepEqual(result, { scheduled: 1, delivered: 0 });

    const completed = await client.query(
      "SELECT status,recipient_count,last_customer_id FROM notification_campaigns WHERE id=$1::bigint",
      [campaign.rows[0].id]
    );
    assert.deepEqual(completed.rows[0], {
      status: "COMPLETED",
      recipient_count: "1",
      last_customer_id: customerId,
    });

    const outbox = await client.query(
      "SELECT id,customer_id,subscription_id,category,title,body,campaign_id,status FROM notification_outbox"
    );
    assert.equal(outbox.rowCount, 1);
    assert.equal(outbox.rows[0].customer_id, customerId);
    assert.equal(outbox.rows[0].subscription_id, "1");
    assert.equal(outbox.rows[0].campaign_id, campaign.rows[0].id);
    assert.equal(outbox.rows[0].category, "PROMOTION");
    assert.equal(outbox.rows[0].status, "PENDING",
      "the outbox remains pending until valid VAPID configuration is supplied");

    const vapidEnv = {
      VAPID_PUBLIC_KEY: "test-public-key",
      VAPID_PRIVATE_KEY: "test-private-key",
      VAPID_SUBJECT: "mailto:alerts@my-shop.com",
    };
    assert.equal(isValidVapidSubject(vapidEnv.VAPID_SUBJECT), true);
    const pushRequests = [];
    const delivered = await runScheduledEngagement(sql, vapidEnv, {
      send: async (request) => {
        pushRequests.push(request);
        return { kind: "accepted" };
      },
    });
    assert.deepEqual(delivered, { scheduled: 0, delivered: 1 });
    assert.equal(pushRequests.length, 1,
      "one queued subscription should be sent through the injected Push transport");
    assert.equal(pushRequests[0].subscription.endpoint, "https://push.example.test/subscription/1");
    assert.equal(pushRequests[0].vapid.subject, "mailto:alerts@my-shop.com");

    const accepted = await client.query(
      "SELECT status,attempt_count FROM notification_outbox WHERE id=$1::bigint",
      [outbox.rows[0].id]
    );
    assert.deepEqual(accepted.rows[0], { status: "ACCEPTED", attempt_count: 1 });
    const attempts = await client.query(
      "SELECT outbox_id,subscription_id,attempt_number,push_response_status,error_category FROM notification_delivery_attempts"
    );
    assert.equal(attempts.rowCount, 1);
    assert.equal(attempts.rows[0].outbox_id, outbox.rows[0].id);
    assert.equal(attempts.rows[0].subscription_id, "1");
    assert.equal(attempts.rows[0].push_response_status, 201);
    assert.equal(attempts.rows[0].error_category, null);
    const lastDelivery = await client.query(
      "SELECT last_delivery_at FROM push_subscriptions WHERE id=$1::bigint",
      ["1"]
    );
    assert.ok(lastDelivery.rows[0].last_delivery_at,
      "accepted delivery must update the subscription's last-delivery timestamp");
  } finally {
    await client.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE').catch(() => {});
    client.release();
    await pool.end();
  }
});


test("birthday and inactivity reminders are queued idempotently and delivered from PostgreSQL", {
  skip: !databaseUrl,
}, async () => {
  const pool = new Pool({ connectionString: databaseUrl });
  const schema = "loyalty_automated_events_" + randomUUID().replace(/-/g, "");
  const client = await pool.connect();

  try {
    await client.query('CREATE SCHEMA "' + schema + '"');
    await client.query('SET search_path TO "' + schema + '"');
    await client.query(`
      CREATE TABLE notification_settings (
        id INTEGER PRIMARY KEY,
        birthday_enabled BOOLEAN NOT NULL DEFAULT TRUE,
        inactivity_enabled BOOLEAN NOT NULL DEFAULT TRUE,
        campaigns_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        business_time_zone TEXT NOT NULL DEFAULT 'Africa/Tripoli',
        inactivity_days INTEGER NOT NULL DEFAULT 30
      );
      INSERT INTO notification_settings(id) VALUES (1);

      CREATE TABLE customers (
        id BIGSERIAL PRIMARY KEY,
        date_of_birth TEXT,
        last_visit_at TIMESTAMPTZ
      );
      CREATE TABLE push_subscriptions (
        id BIGSERIAL PRIMARY KEY,
        customer_id BIGINT NOT NULL,
        endpoint TEXT NOT NULL,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        expiration_time TIMESTAMPTZ,
        revoked_at TIMESTAMPTZ,
        last_delivery_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE customer_notification_events (
        id BIGSERIAL PRIMARY KEY,
        customer_id BIGINT NOT NULL,
        category TEXT NOT NULL,
        event_key TEXT NOT NULL UNIQUE,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE notification_outbox (
        id BIGSERIAL PRIMARY KEY,
        customer_id BIGINT NOT NULL,
        subscription_id BIGINT NOT NULL,
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        click_url TEXT NOT NULL DEFAULT '/',
        campaign_id BIGINT,
        related_transaction_id BIGINT,
        idempotency_key TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'PENDING',
        attempt_count INTEGER NOT NULL DEFAULT 0,
        next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        claimed_at TIMESTAMPTZ,
        last_error_category TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        sent_at TIMESTAMPTZ,
        accepted_at TIMESTAMPTZ
      );
      CREATE TABLE notification_delivery_attempts (
        id BIGSERIAL PRIMARY KEY,
        outbox_id BIGINT NOT NULL,
        subscription_id BIGINT NOT NULL,
        attempt_number INTEGER NOT NULL,
        push_response_status INTEGER,
        error_category TEXT,
        attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(outbox_id,attempt_number)
      );
    `);

    const birthday = await client.query(
      "INSERT INTO customers(date_of_birth) VALUES ('1990-' || TO_CHAR(NOW() AT TIME ZONE 'Africa/Tripoli','MM-DD')) RETURNING id"
    );
    const inactive = await client.query(
      "INSERT INTO customers(last_visit_at) VALUES (NOW()-INTERVAL '45 days') RETURNING id"
    );
    for (const row of [birthday.rows[0], inactive.rows[0]]) {
      await client.query(
        "INSERT INTO push_subscriptions(customer_id,endpoint,p256dh,auth) VALUES ($1,$2,$3,$4)",
        [row.id,"https://push.example.test/subscription/" + row.id,"test-p256dh","test-auth"]
      );
    }

    const sql = async (statement, params = []) => (await client.query(statement, params)).rows;
    const queued = await runScheduledEngagement(sql, {});
    assert.deepEqual(queued, { scheduled: 2, delivered: 0 },
      "birthday and inactivity events should be scheduled while VAPID is not configured");

    const events = await client.query(
      "SELECT category,event_key FROM customer_notification_events ORDER BY category"
    );
    assert.deepEqual(events.rows.map((row) => row.category), ["BIRTHDAY","INACTIVITY"]);
    assert.equal(new Set(events.rows.map((row) => row.event_key)).size, 2);

    const outbox = await client.query(
      "SELECT id,customer_id,subscription_id,category,status FROM notification_outbox ORDER BY category"
    );
    assert.equal(outbox.rowCount, 2);
    assert.deepEqual(outbox.rows.map((row) => row.category), ["BIRTHDAY","INACTIVITY"]);
    assert.ok(outbox.rows.every((row) => row.status === "PENDING"));

    const ready = await runScheduledEngagement(sql, {
      VAPID_PUBLIC_KEY: "test-public-key",
      VAPID_PRIVATE_KEY: "test-private-key",
      VAPID_SUBJECT: "mailto:alerts@my-shop.com",
    }, {
      send: async () => ({ kind: "accepted" }),
    });
    assert.deepEqual(ready, { scheduled: 0, delivered: 2 },
      "existing birthday and inactivity queue items should deliver after VAPID becomes ready");

    const statuses = await client.query(
      "SELECT status,COUNT(*)::int AS count FROM notification_outbox GROUP BY status ORDER BY status"
    );
    assert.deepEqual(statuses.rows, [{ status: "ACCEPTED", count: 2 }]);

    const attemptCount = await client.query(
      "SELECT COUNT(*)::int AS count FROM notification_delivery_attempts"
    );
    assert.equal(attemptCount.rows[0].count, 2);

    const repeated = await runScheduledEngagement(sql, {
      VAPID_PUBLIC_KEY: "test-public-key",
      VAPID_PRIVATE_KEY: "test-private-key",
      VAPID_SUBJECT: "mailto:alerts@my-shop.com",
    }, {
      send: async () => ({ kind: "accepted" }),
    });
    assert.deepEqual(repeated, { scheduled: 0, delivered: 0 },
      "re-running the scheduled job must not duplicate birthday or inactivity events");
  } finally {
    await client.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE').catch(() => {});
    client.release();
    await pool.end();
  }
});
