// HTTP-level tests: the real Worker fetch handler against a real PostgreSQL schema.
import { describe, test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

const databaseUrl = process.env.TEST_DATABASE_URL;

describe("Worker API against PostgreSQL", { skip: !databaseUrl }, () => {
  const schema = "api_test_" + randomUUID().replace(/-/g, "");
  let worker, shim, db, env;

  async function call(path, { body, headers = {}, ip = "10.0.0.1", method } = {}) {
    const response = await worker.fetch(new Request("https://app.test" + path, {
      method: method || (body ? "POST" : "GET"),
      headers: { "CF-Connecting-IP": ip, "Content-Type": "application/json", ...headers },
      body: body ? JSON.stringify(body) : undefined,
    }), env);
    const text = await response.text();
    let data = text;
    try { data = JSON.parse(text); } catch {}
    return { status: response.status, data, headers: response.headers };
  }

  const count = (results, status) => results.filter((r) => r.status === status).length;
  const register_ = (name, phone, ip) =>
    call("/api/register", { body: { full_name: name, phone, pin: "246810", pin_confirmation: "246810" }, ip });

  async function cashier() {
    const res = await call("/api/staff/pin/verify", { body: { pin: "4321" }, ip: "10.9.9.9" });
    assert.equal(res.status, 200);
    return { Cookie: res.headers.get("set-cookie").split(";")[0] };
  }
  const txCount = async () => (await db.query("SELECT COUNT(*)::int n FROM transactions")).rows[0].n;

  before(async () => {
    register("./helpers/neon-loader.mjs", import.meta.url);
    shim = await import("./helpers/neon-pg.mjs");
    worker = (await import("../src/index.js")).default;
    db = new pg.Client({ connectionString: databaseUrl });
    await db.connect();
    await db.query(`CREATE SCHEMA ${schema}`);
    await db.query(`SET search_path TO ${schema}`);
    await db.query(await readFile(new URL("../schema.sql", import.meta.url), "utf8"));
    const url = new URL(databaseUrl);
    url.searchParams.set("options", `-c search_path=${schema}`);
    env = { DATABASE_URL: url.href, ADMIN_SECRET: "test-admin", INITIAL_STAFF_PIN: "4321" };
  });

  beforeEach(async () => {
    await db.query(
      "TRUNCATE customers, transactions, customer_qr_history, staff_sessions, " +
      "staff_pin_attempts, customer_pin_attempts, registration_rate_limits, manager_sessions, staff_security_config RESTART IDENTITY CASCADE"
    );
  });

  after(async () => {
    await shim.closeAll();
    await db.query(`DROP SCHEMA ${schema} CASCADE`);
    await db.end();
  });

  for (const kind of ["earn", "redeem"]) {
    test(`replayed ${kind.toUpperCase()} returns the full customer and writes once`, async () => {
      const { data: reg } = await register_("Test Person", "0910000001");
      const headers = await cashier();
      const qr_token = reg.customer.qr_token;
      await call("/api/staff/earn", { headers, body: { qr_token, amount_lyd: "1000", operation_id: randomUUID() } });
      const body = kind === "earn"
        ? { qr_token, amount_lyd: "10", operation_id: randomUUID() }
        : { qr_token, points: "200", operation_id: randomUUID() };
      const first = await call(`/api/staff/${kind}`, { headers, body });
      const replay = await call(`/api/staff/${kind}`, { headers, body });
      assert.equal(replay.status, 200);
      assert.equal(replay.data.duplicate, true);
      assert.equal(replay.data.customer.full_name, "Test Person");
      assert.equal(replay.data.customer.qr_token, qr_token);
      assert.equal(replay.data.customer.points, first.data.customer.points);
      assert.equal(await txCount(), 2);
    });
  }

  test("200 points issue one 100 LYD shopping voucher; partial blocks fail and refunds restore points", async () => {
    const { data: reg } = await register_("Voucher Customer", "0910000099");
    const headers = await cashier();
    const qr_token = reg.customer.qr_token;
    const earn = await call("/api/staff/earn", {
      headers, body: { qr_token, amount_lyd: "1000", operation_id: randomUUID() },
    });
    assert.equal(earn.status, 200);
    assert.equal(earn.data.customer.points, 200);

    const partial = await call("/api/staff/redeem", {
      headers, body: { qr_token, points: "100", operation_id: randomUUID() },
    });
    assert.equal(partial.status, 400);
    assert.equal(await txCount(), 1);

    const body = { qr_token, points: "200", operation_id: randomUUID() };
    const first = await call("/api/staff/redeem", { headers, body });
    const replay = await call("/api/staff/redeem", { headers, body });
    assert.equal(first.status, 200);
    assert.equal(first.data.voucher_count, 1);
    assert.equal(first.data.voucher_value_lyd, 100);
    assert.equal(first.data.discount_lyd, 100);
    assert.equal(first.data.customer.points, 0);
    assert.equal(replay.status, 200);
    assert.equal(replay.data.duplicate, true);
    assert.equal(await txCount(), 2);

    const refund = await call("/api/staff/refund", {
      headers, body: { qr_token, transaction_id: first.data.transaction.id },
    });
    assert.equal(refund.status, 200);
    assert.equal(refund.data.customer.points, 200);
    assert.equal(await txCount(), 3);
  });

  test("voucher balances support partial invoice use and exact restoration across refunds", async () => {
    const { data: reg } = await register_("Invoice Voucher Customer", "0910000098");
    const headers = await cashier();
    const qr_token = reg.customer.qr_token;

    const earn = await call("/api/staff/earn", {
      headers, body: { qr_token, amount_lyd: "1000", operation_id: randomUUID() },
    });
    assert.equal(earn.status, 200);
    assert.equal(earn.data.earned_points, 200);

    const redeem = await call("/api/staff/redeem", {
      headers, body: { qr_token, points: "200", operation_id: randomUUID() },
    });
    assert.equal(redeem.status, 200);
    assert.equal(redeem.data.vouchers.length, 1);
    const voucherCode = redeem.data.vouchers[0].voucher_code;

    const firstInvoice = await call("/api/staff/earn", {
      headers, body: {
        qr_token, amount_lyd: "40", voucher_code: voucherCode,
        operation_id: randomUUID(), payment_method: "CASH",
      },
    });
    assert.equal(firstInvoice.status, 200);
    assert.equal(firstInvoice.data.invoice.amount_collected_lyd, "0.00");
    assert.equal(firstInvoice.data.invoice.eligible_purchase_lyd, "0.00");
    assert.equal(firstInvoice.data.voucher_applied_lyd, 40);
    assert.equal(firstInvoice.data.voucher_remaining_lyd, 60);

    const secondInvoice = await call("/api/staff/earn", {
      headers, body: {
        qr_token, amount_lyd: "80", voucher_code: voucherCode,
        operation_id: randomUUID(), payment_method: "CASH",
      },
    });
    assert.equal(secondInvoice.status, 200);
    assert.equal(secondInvoice.data.invoice.amount_collected_lyd, "20.00");
    assert.equal(secondInvoice.data.invoice.eligible_purchase_lyd, "20.00");
    assert.equal(secondInvoice.data.earned_points, 4);
    assert.equal(secondInvoice.data.voucher_remaining_lyd, 0);

    const secondRefund = await call("/api/staff/refund", {
      headers, body: { qr_token, transaction_id: secondInvoice.data.transaction.id },
    });
    assert.equal(secondRefund.status, 200);
    assert.equal(secondRefund.data.restored_voucher_lyd, 60);
    assert.equal(Number(secondRefund.data.vouchers[0].remaining_value_lyd), 60);

    const firstRefund = await call("/api/staff/refund", {
      headers, body: { qr_token, transaction_id: firstInvoice.data.transaction.id },
    });
    assert.equal(firstRefund.status, 200);
    assert.equal(firstRefund.data.restored_voucher_lyd, 40);
    assert.equal(Number(firstRefund.data.vouchers[0].remaining_value_lyd), 100);
    assert.equal(firstRefund.data.vouchers[0].status, "AVAILABLE");
  });

  test("customer registration and login require a six-digit PIN and issue an HttpOnly session", async () => {
    const response = await register_("PIN Customer", "0910000097");
    assert.equal(response.status, 201);
    const setCookie = response.headers.get("set-cookie") || "";
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Strict/);
    assert.doesNotMatch(JSON.stringify(response.data), /customer_pin_hash|customer_pin_salt|246810/);

    const wrongPin = await call("/api/login", { body: { phone: "0910000097", pin: "000000" } });
    assert.equal(wrongPin.status, 401);
    const correctPin = await call("/api/login", { body: { phone: "0910000097", pin: "246810" } });
    assert.equal(correctPin.status, 200);
    assert.match(correctPin.headers.get("set-cookie") || "", /HttpOnly/);
  });

  test("customer PIN login accepts Arabic-Indic, Persian, and localized phone digits", async () => {
    await register_("Localized PIN Customer", "0910000113");

    const arabicDigits = await call("/api/login", {
      body: { phone: "٠٩١٠٠٠٠١١٣", pin: "٢٤٦٨١٠" },
      ip: "10.1.1.13",
    });
    assert.equal(arabicDigits.status, 200);

    const persianDigits = await call("/api/login", {
      body: { phone: "0910000113", pin: "۲۴۶۸۱۰" },
      ip: "10.1.1.14",
    });
    assert.equal(persianDigits.status, 200);
  });

  test("customer card login and session restore survive transaction-history query failures", async () => {
    const registration = await register_("History Failure Customer", "0910000111");
    assert.equal(registration.status, 201);

    await db.query("ALTER TABLE transactions RENAME TO transactions_unavailable");
    try {
      const login = await call("/api/login", {
        body: { phone: "0910000111", pin: "246810" },
        ip: "10.1.1.11",
      });
      assert.equal(login.status, 200);
      assert.deepEqual(login.data.transactions, []);
      const cookie = (login.headers.get("set-cookie") || "").split(";")[0];
      assert.ok(cookie);

      const restored = await call("/api/customer/session", { headers: { Cookie: cookie } });
      assert.equal(restored.status, 200);
      assert.equal(restored.data.authenticated, true);
      assert.deepEqual(restored.data.transactions, []);
    } finally {
      await db.query("ALTER TABLE transactions_unavailable RENAME TO transactions");
    }
  });

  test("parallel customer PIN attempts are atomically throttled by phone and IP", async () => {
    await register_("PIN Rate Limit Customer", "0910000112");
    const results = await Promise.all(Array.from({ length: 40 }, () =>
      call("/api/login", {
        body: { phone: "0910000112", pin: "000000" },
        ip: "10.1.1.12",
      })
    ));
    assert.ok(count(results, 401) <= 4, `${count(results, 401)} guesses were evaluated`);
    assert.equal(count(results, 401) + count(results, 429), 40);
  });

  test("money operations never select a customer by partial name", async () => {
    await register_("Mohamed Example", "0910000002");
    const headers = await cashier();
    for (const [path, extra] of [["earn", { amount_lyd: "10" }], ["redeem", { points: "200" }], ["refund", {}]]) {
      const res = await call(`/api/staff/${path}`, {
        headers, body: { query: "moh", operation_id: randomUUID(), ...extra },
      });
      assert.equal(res.status, 404, path);
    }
    assert.equal(await txCount(), 0);
    const lookup = await call("/api/staff/identify", { headers, body: { query: "moh" } });
    assert.equal(lookup.status, 200, "name search stays available for identification");
  });

  test("QR cannot be regenerated or revoked from a partial name", async () => {
    const { data: reg } = await register_("Mohamed Example", "0910000003");
    for (const action of ["regenerate", "revoke"]) {
      const res = await call("/api/admin/qr", {
        headers: { "X-Admin-Secret": "test-admin" }, body: { action, query: "moh" },
      });
      assert.equal(res.status, 404, action);
    }
    const row = (await db.query("SELECT qr_token, qr_status FROM customers")).rows[0];
    assert.deepEqual(row, { qr_token: reg.customer.qr_token, qr_status: "ACTIVE" });
  });

  test("parallel wrong PINs cannot exceed the attempt limit", async () => {
    await call("/api/staff/session/status");
    const results = await Promise.all(Array.from({ length: 40 }, () =>
      call("/api/staff/pin/verify", { body: { pin: "0000" } })));
    assert.ok(count(results, 401) <= 4, `${count(results, 401)} guesses were evaluated`);
    assert.equal(count(results, 401) + count(results, 429), 40);
    const locked = await call("/api/staff/pin/verify", { body: { pin: "4321" } });
    assert.equal(locked.status, 429);
  });

  test("parallel wrong admin secrets cannot exceed the attempt limit", async () => {
    const results = await Promise.all(Array.from({ length: 40 }, () =>
      call("/api/manager/login", { body: { admin_secret: "wrong" } })));
    assert.ok(count(results, 403) <= 4, `${count(results, 403)} guesses were evaluated`);
  });

  test("parallel registrations respect the per-IP limit", async () => {
    const results = await Promise.all(Array.from({ length: 40 }, (_, i) =>
      register_("Bulk " + i, "09200000" + String(i).padStart(2, "0"))));
    assert.ok(count(results, 201) <= 12, `${count(results, 201)} registrations accepted`);
  });

  test("phone enumeration is throttled but successful logins are not", async () => {
    await register_("Real Person", "0910000004");
    for (let i = 0; i < 30; i++) {
      assert.equal((await call("/api/login", { body: { phone: "0910000004", pin: "246810" }, ip: "10.1.1.1" })).status, 200);
    }
    const misses = [];
    for (let i = 0; i < 30; i++) {
      misses.push(await call("/api/login", { body: { phone: "09300000" + String(i).padStart(2, "0"), pin: "246810" }, ip: "10.2.2.2" }));
    }
    assert.ok(count(misses, 401) <= 20);
    assert.ok(count(misses, 429) >= 10);
  });

  test("responses carry transport and framing protections", async () => {
    for (const path of ["/", "/api/staff/session/status"]) {
      const { headers } = await call(path);
      assert.match(headers.get("strict-transport-security") || "", /max-age=/);
      assert.equal(headers.get("referrer-policy"), "no-referrer");
      assert.match(headers.get("content-security-policy") || "", /frame-ancestors 'self'/);
    }
  });

  // Characterization tests: protections that must keep working.
  test("staff and manager boundaries are enforced", async () => {
    await call("/api/staff/session/status");
    assert.equal((await call("/api/staff/identify", { body: { query: "x" } })).status, 401);
    const headers = await cashier();
    assert.equal((await call("/api/manager/customers", { headers })).status, 401);
    assert.equal((await call("/api/admin/pin", { headers, body: { action: "reset" } })).status, 403);
  });

  test("concurrent duplicates create one EARN and one REFUND", async () => {
    const { data: reg } = await register_("Race Person", "0910000005");
    const headers = await cashier();
    const qr_token = reg.customer.qr_token;
    const body = { qr_token, amount_lyd: "25.50", operation_id: randomUUID() };
    await Promise.all(Array.from({ length: 8 }, () => call("/api/staff/earn", { headers, body })));
    assert.equal(await txCount(), 1);
    const refunds = await Promise.all(Array.from({ length: 8 }, () =>
      call("/api/staff/refund", { headers, body: { qr_token, transaction_id: 1 } })));
    assert.equal(count(refunds, 200), 1);
    const row = (await db.query("SELECT points, total_spent_lyd FROM customers")).rows[0];
    assert.equal(row.points, 0);
    assert.equal(Number(row.total_spent_lyd), 0);
  });

  test("injection strings are treated as data", async () => {
    await register_("Safe Person", "0910000006");
    const headers = await cashier();
    const res = await call("/api/staff/identify", { headers, body: { query: "' OR 1=1; DROP TABLE customers;--" } });
    assert.equal(res.status, 404);
    assert.equal((await db.query("SELECT COUNT(*)::int n FROM customers")).rows[0].n, 1);
  });

  test("database outage returns a generic error", async () => {
    const res = await worker.fetch(new Request("https://app.test/api/login", {
      method: "POST", body: JSON.stringify({ phone: "0910000000", pin: "246810" }),
    }), { DATABASE_URL: "postgresql://nobody:x@127.0.0.1:1/none" });
    assert.equal(res.status, 500);
    assert.doesNotMatch(await res.text(), /ECONNREFUSED|127\.0\.0\.1/);
  });
});
