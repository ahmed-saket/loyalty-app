// HTTP-level tests: the real Worker fetch handler against a real PostgreSQL schema.
import { describe, test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

const databaseUrl = process.env.TEST_DATABASE_URL;

describe("Worker API against PostgreSQL", { skip: !databaseUrl }, () => {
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
    call("/api/register", { body: { full_name: name, phone, accept_terms: true }, ip });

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
    await db.query("SET search_path TO public");
    await db.query(await readFile(new URL("../schema.sql", import.meta.url), "utf8"));
    env = { DATABASE_URL: databaseUrl, ADMIN_SECRET: "test-admin", INITIAL_STAFF_PIN: "4321", CUSTOMER_SESSION_SECRET: "integration-test-customer-session-secret-0123456789" };
    const tableCheck = await db.query(
      "SELECT current_database() AS database_name,current_schema() AS schema_name," +
      "current_schemas(true) AS search_path,to_regclass('public.registration_rate_limits') AS qualified_table," +
      "to_regclass('registration_rate_limits') AS registration_table"
    );
    assert.ok(tableCheck.rows[0].registration_table, "test database schema must include registration rate limits");
    const adapterSql = shim.neon(databaseUrl);
    const adapterTableCheck = await adapterSql(
      "SELECT current_database() AS database_name,current_user AS database_user,current_schema() AS schema_name," +
      "current_schemas(true) AS search_path,to_regclass('public.registration_rate_limits') AS qualified_table," +
      "to_regclass('registration_rate_limits') AS registration_table"
    );
    assert.ok(adapterTableCheck[0].registration_table,
      "test Neon adapter must resolve initialized database tables: " + JSON.stringify({
        direct: tableCheck.rows[0],
        adapter: adapterTableCheck[0],
      }));
  });

  beforeEach(async () => {
    await db.query(
      "TRUNCATE customers, transactions, customer_qr_history, staff_sessions, " +
      "staff_pin_attempts, registration_rate_limits, manager_sessions, staff_security_config RESTART IDENTITY CASCADE"
    );
  });

  after(async () => {
    await shim.closeAll();
    await db.end();
  });

  for (const kind of ["earn", "redeem"]) {
    test(`replayed ${kind.toUpperCase()} returns the full customer and writes once`, async () => {
      const { data: reg } = await register_("Test Person", "0910000001");
      const headers = await cashier();
      const qr_token = reg.customer.qr_token;
      await call("/api/staff/earn", { headers, body: { qr_token, amount_lyd: "50", operation_id: randomUUID() } });
      const body = kind === "earn"
        ? { qr_token, amount_lyd: "10", operation_id: randomUUID() }
        : { qr_token, points: "10", operation_id: randomUUID() };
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

  test("money operations never select a customer by partial name", async () => {
    await register_("Mohamed Example", "0910000002");
    const headers = await cashier();
    for (const [path, extra] of [["earn", { amount_lyd: "10" }], ["redeem", { points: "1" }], ["refund", { transaction_id: 1 }]]) {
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

  test("registration requires explicit affirmative terms acceptance", async () => {
    const missing = await call("/api/register", {
      body: { full_name: "Missing Consent", phone: "0910000091" },
      ip: "10.8.0.1",
    });
    assert.equal(missing.status, 400);

    const declined = await call("/api/register", {
      body: { full_name: "Declined Consent", phone: "0910000092", accept_terms: false },
      ip: "10.8.0.2",
    });
    assert.equal(declined.status, 400);

    const accepted = await call("/api/register", {
      body: { full_name: "Accepted Consent", phone: "0910000093", accept_terms: true },
      ip: "10.8.0.3",
    });
    assert.equal(accepted.status, 201);

    const saved = await db.query(
      "SELECT terms_accepted_at IS NOT NULL AS accepted FROM customers WHERE phone='0910000093'"
    );
    assert.deepEqual(saved.rows, [{ accepted: true }]);
    const rejectedRows = await db.query(
      "SELECT COUNT(*)::int AS count FROM customers WHERE phone IN ('0910000091','0910000092')"
    );
    assert.equal(rejectedRows.rows[0].count, 0);
  });

  test("parallel registrations respect the per-IP limit", async () => {
    const results = await Promise.all(Array.from({ length: 40 }, (_, i) =>
      register_("Bulk " + i, "09200000" + String(i).padStart(2, "0"))));
    assert.ok(count(results, 201) <= 12, `${count(results, 201)} registrations accepted`);
  });

  test("phone enumeration is throttled while valid enrolled-device logins work", async () => {
    const registration = await register_("Real Person", "0910000004");
    const device_id = registration.data.customer_device_id;
    assert.match(device_id, /^[A-Za-z0-9_-]{20,100}$/);
    for (let i = 0; i < 30; i++) {
      assert.equal((await call("/api/login", {
        body: { phone: "0910000004", device_id }, ip: "10.1.1.1",
      })).status, 200);
    }
    const misses = [];
    for (let i = 0; i < 30; i++) {
      misses.push(await call("/api/login", { body: { phone: "09300000" + String(i).padStart(2, "0") }, ip: "10.2.2.2" }));
    }
    assert.ok(count(misses, 403) <= 20);
    assert.ok(count(misses, 429) >= 10);
  });

  test("an unpaired device cannot retrieve customer data or receive a session", async () => {
    await register_("Unenrolled Device Person", "0910000020");
    const login = await call("/api/login", {
      body: { phone: "0910000020", device_id: "u".repeat(32) },
    });
    assert.equal(login.status, 403);
    assert.equal(login.data.customer, undefined);
    assert.equal(login.data.transactions, undefined);
    assert.doesNotMatch(login.headers.get("set-cookie") || "", /nafaes_customer=/);
  });

  test("cashier pairing authorizes a new device without exposing data before approval", async () => {
    const registration = await register_("Pairing Person", "0910000021");
    const device_id = "p".repeat(32);
    const rejected = await call("/api/login", {
      body: { phone: "0910000021", device_id },
    });
    assert.equal(rejected.status, 403);
    assert.equal(rejected.data.customer, undefined);

    const headers = await cashier();
    const paired = await call("/api/staff/device/pair", {
      headers,
      body: { qr_token: registration.data.customer.qr_token, device_id },
    });
    assert.equal(paired.status, 200);
    assert.equal(paired.data.ok, true);

    const login = await call("/api/login", {
      body: { phone: "0910000021", device_id },
    });
    assert.equal(login.status, 200);
    assert.equal(login.data.customer.full_name, "Pairing Person");
    assert.match(login.headers.get("set-cookie") || "", /nafaes_customer=/);
  });

  test("duplicate self-registration never returns an existing customer's card or QR", async () => {
    const registration = await register_("Original Person", "0910000022");
    const duplicate = await call("/api/register", {
      body: { full_name: "Impersonator", phone: "0910000022", accept_terms: true },
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.data.customer, undefined);
    assert.equal(duplicate.data.customer_device_id, undefined);
    const row = (await db.query("SELECT qr_token FROM customers WHERE phone='0910000022'")).rows[0];
    assert.equal(row.qr_token, registration.data.customer.qr_token);
  });

  test("responses carry transport and framing protections", async () => {
    for (const path of ["/", "/api/staff/session/status"]) {
      const { headers } = await call(path);
      assert.match(headers.get("strict-transport-security") || "", /max-age=/);
      assert.equal(headers.get("referrer-policy"), "no-referrer");
      assert.match(headers.get("content-security-policy") || "", /frame-ancestors 'self'/);
    }
  });

  test("legacy PIN disable state cannot bypass staff authentication", async () => {
    await call("/api/staff/session/status");
    await db.query("UPDATE staff_security_config SET pin_enabled=FALSE WHERE id=1");
    const status = await call("/api/staff/session/status");
    assert.equal(status.data.pin_enabled, true);
    assert.equal(status.data.authenticated, false);

    const publicStaff = await call("/api/staff/identify", { body: { query: "x" } });
    assert.equal(publicStaff.status, 401);

    const disable = await call("/api/admin/pin", {
      headers: { "X-Admin-Secret": "test-admin" },
      body: { action: "toggle", pin_enabled: false },
    });
    assert.equal(disable.status, 409);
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

  test("registration issues a signed device session and engagement APIs require it", async () => {
    const registration = await register_("Engagement Person", "0910000011");
    assert.equal(registration.status, 201);
    assert.match(registration.data.customer_device_id, /^[A-Za-z0-9_-]{20,100}$/);
    const secondCustomer = await register_("Another Customer", "0910000012");
    assert.equal(secondCustomer.status, 201);
    const foreignDeviceLogin = await call("/api/login", {
      body: {
        phone: "0910000012",
        device_id: registration.data.customer_device_id,
        notification_permission: "granted",
        geolocation_permission: "granted",
      },
    });
    assert.equal(foreignDeviceLogin.status, 403);
    assert.equal(foreignDeviceLogin.data.customer, undefined);
    assert.equal(foreignDeviceLogin.data.transactions, undefined);
    assert.doesNotMatch(foreignDeviceLogin.headers.get("set-cookie") || "", /nafaes_customer=/);
    const originalDeviceOwner = await db.query(
      "SELECT d.customer_id,c.id AS registered_customer_id FROM customer_devices d " +
      "JOIN customers c ON c.id=d.customer_id WHERE d.device_id=$1 AND c.phone=$2",
      [registration.data.customer_device_id, "0910000011"]
    );
    assert.equal(originalDeviceOwner.rows.length, 1);
    assert.equal(Number(originalDeviceOwner.rows[0].customer_id), Number(originalDeviceOwner.rows[0].registered_customer_id));

    const setCookie = registration.headers.get("set-cookie") || "";
    assert.match(setCookie, /nafaes_customer=/);
    const customerCookie = setCookie.split(";")[0];

    const unauthenticated = await call("/api/engagement/permissions", {
      body: { notification_permission: "granted", geolocation_permission: "granted" },
    });
    assert.equal(unauthenticated.status, 401);

    const permissions = await call("/api/engagement/permissions", {
      headers: { Cookie: customerCookie },
      body: { notification_permission: "granted", geolocation_permission: "granted" },
    });
    assert.equal(permissions.status, 200);

    const login = await call("/api/login", {
      body: {
        phone: "0910000011",
        device_id: registration.data.customer_device_id,
        notification_permission: "unknown",
        geolocation_permission: "unknown",
      },
    });
    assert.equal(login.status, 200);
    const persistedPermissions = await db.query(
      "SELECT notification_permission,geolocation_permission FROM customer_devices WHERE device_id=$1",
      [registration.data.customer_device_id]
    );
    assert.deepEqual(persistedPermissions.rows[0], {
      notification_permission: "granted",
      geolocation_permission: "granted",
    });

    const rejectedEndpoint = await call("/api/engagement/subscription", {
      headers: { Cookie: customerCookie },
      body: {
        subscription: {
          endpoint: "https://attacker.example/push",
          keys: { p256dh: "A".repeat(87), auth: "A".repeat(22) },
        },
      },
    });
    assert.equal(rejectedEndpoint.status, 400);

    const subscription = {
      endpoint: "https://fcm.googleapis.com/fcm/send/test-device",
      expirationTime: null,
      keys: { p256dh: "A".repeat(87), auth: "A".repeat(22) },
    };
    const initialSubscription = await call("/api/engagement/subscription", {
      headers: { Cookie: customerCookie },
      body: { subscription },
    });
    assert.equal(initialSubscription.status, 200);
    const subscriptionRow = await db.query(
      "SELECT id,customer_id FROM push_subscriptions WHERE device_id=$1",
      [registration.data.customer_device_id]
    );
    await db.query(
      "INSERT INTO notification_outbox(customer_id,subscription_id,category,title,body,click_url,idempotency_key) " +
      "VALUES ($1,$2,'PROMOTION','Test','Pending test message','/',$3)",
      [subscriptionRow.rows[0].customer_id, subscriptionRow.rows[0].id, "test-pending:" + subscriptionRow.rows[0].id]
    );
    const refreshedSubscription = await call("/api/engagement/subscription", {
      headers: { Cookie: customerCookie },
      body: { subscription },
    });
    assert.equal(refreshedSubscription.status, 200);
    const pendingMessage = await db.query(
      "SELECT status FROM notification_outbox WHERE subscription_id=$1",
      [subscriptionRow.rows[0].id]
    );
    assert.equal(pendingMessage.rows[0].status, "PENDING");
  });

  test("manager engagement settings constrain inactivity thresholds and campaigns are same-origin", async () => {
    const login = await call("/api/manager/login", { body: { admin_secret: "test-admin" } });
    assert.equal(login.status, 200);
    const headers = { Cookie: (login.headers.get("set-cookie") || "").split(";")[0] };
    const settings = {
      business_time_zone: "Africa/Tripoli",
      shop_latitude: null, shop_longitude: null,
      nearby_radius_m: 500, location_accuracy_m: 150,
      nearby_cooldown_minutes: 720, visit_cooldown_minutes: 1440,
      visit_dedupe_minutes: 30, inactivity_days: 45,
      birthday_enabled: true, nearby_enabled: true, campaigns_enabled: true,
      loyalty_enabled: true, inactivity_enabled: true, visit_enabled: true,
    };
    const saved = await call("/api/manager/engagement/settings", { headers, body: settings });
    assert.equal(saved.status, 200);
    const invalid = await call("/api/manager/engagement/settings", {
      headers, body: { ...settings, inactivity_days: 31 },
    });
    assert.equal(invalid.status, 400);

    const campaign = await call("/api/manager/engagement/campaigns", {
      headers,
      body: { title: "Test campaign", body: "No live push is sent by this test.", click_url: "https://attacker.example", scheduled_at: null },
    });
    assert.equal(campaign.status, 201);
    assert.equal(campaign.data.campaign.click_url, "/");
    const cancel = await call("/api/manager/engagement/campaigns/" + campaign.data.campaign.id + "/cancel", {
      headers, body: {},
    });
    assert.equal(cancel.status, 200);
  });

  test("database outage returns a generic error", async () => {
    const res = await worker.fetch(new Request("https://app.test/api/login", {
      method: "POST", body: JSON.stringify({ phone: "0910000000" }),
    }), {
      DATABASE_URL: "postgresql://nobody:x@127.0.0.1:1/none",
      CUSTOMER_SESSION_SECRET: "outage-test-customer-session-secret-0123456789",
    });
    assert.equal(res.status, 500);
    assert.doesNotMatch(await res.text(), /ECONNREFUSED|127\.0\.0\.1/);
  });
});
