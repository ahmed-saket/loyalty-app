import assert from "node:assert/strict";
import pg from "pg";

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(name + " is required.");
  return value;
}

const baseUrl = new URL(required("STAGING_BASE_URL"));
if (baseUrl.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(baseUrl.hostname)) {
  throw new Error("STAGING_BASE_URL must use HTTPS unless it points to localhost.");
}
const databaseUrl = required("STAGING_DATABASE_URL");
const runId = required("LOAD_TEST_RUN_ID");
const adminSecret = required("STAGING_ADMIN_SECRET");
assert.match(runId, /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);

const measurements = [];
let cookie = "";

async function request(path, options = {}, label = path) {
  const started = performance.now();
  const response = await fetch(new URL(path, baseUrl), {
    ...options,
    headers: {
      Accept: "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
      ...(options.headers || {}),
    },
    signal: AbortSignal.timeout(60000),
  });
  const text = await response.text();
  const elapsedMs = performance.now() - started;
  if (!response.ok) {
    throw new Error(label + " returned HTTP " + response.status + ": " + text.slice(0, 500));
  }
  measurements.push({ label, elapsed_ms: Number(elapsedMs.toFixed(1)), response_bytes: Buffer.byteLength(text) });
  return { response, text };
}

async function json(path, label) {
  const result = await request(path, {}, label);
  try {
    return JSON.parse(result.text);
  } catch {
    throw new Error(label + " did not return valid JSON.");
  }
}

function approx(actual, expected, label) {
  assert.ok(Math.abs(Number(actual) - expected) < 0.01,
    label + " mismatch: expected " + expected + ", received " + actual);
}

const db = new pg.Client({ connectionString: databaseUrl, connectionTimeoutMillis: 10000 });
let run;
try {
  await db.connect();
  const runResult = await db.query(
    `SELECT r.run_id::text,r.status,r.customer_count,r.transaction_count,
            r.from_date::text,r.to_date::text,
            (SELECT count(*)::int FROM public.customers c
             WHERE c.email LIKE 'loadtest+' || r.run_id::text || '-%@example.invalid') AS actual_customers,
            (SELECT count(*)::int FROM public.transactions t
             JOIN public.customers c ON c.id=t.customer_id
             WHERE c.email LIKE 'loadtest+' || r.run_id::text || '-%@example.invalid') AS actual_transactions
       FROM public.manager_load_test_runs r
       WHERE r.run_id=$1 AND r.status='SEEDED'`,
    [runId]
  );
  assert.equal(runResult.rows.length, 1, "the requested seeded run must exist in the staging database");
  run = runResult.rows[0];
  assert.equal(Number(run.customer_count), 10000);
  assert.equal(Number(run.transaction_count), 100000);
  assert.equal(Number(run.actual_customers), 10000);
  assert.equal(Number(run.actual_transactions), 100000);

  // Independently check the database's transaction type distribution.
  const typeCounts = await db.query(
    `SELECT tx_type,count(*)::int AS count
       FROM public.transactions t
       JOIN public.customers c ON c.id=t.customer_id
       WHERE c.email LIKE 'loadtest+' || $1 || '-%@example.invalid'
       GROUP BY tx_type`,
    [runId]
  );
  const byType = Object.fromEntries(typeCounts.rows.map((row) => [row.tx_type, Number(row.count)]));
  assert.equal(byType.EARN, 80000);
  assert.equal(byType.REDEEM, 10000);
  assert.equal(byType.REFUND, 10000);

  // Fetch the real deployed Manager page before authenticating.
  const page = await request("/manager", {}, "manager page HTML");
  assert.match(page.text, /لوحة المدير/);
  for (const marker of ['id="section-overview"', 'id="section-transactions"', 'id="section-customers"', 'id="section-integrity"']) {
    assert.ok(page.text.includes(marker), "manager page is missing " + marker);
  }

  // Authenticate through the actual website and retain only the Manager cookie.
  const login = await fetch(new URL("/api/manager/login", baseUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ admin_secret: adminSecret }),
    signal: AbortSignal.timeout(60000),
  });
  const loginText = await login.text();
  assert.equal(login.status, 200, "manager login failed: " + loginText.slice(0, 300));
  const setCookies = typeof login.headers.getSetCookie === "function"
    ? login.headers.getSetCookie()
    : [login.headers.get("set-cookie") || ""];
  const sessionMatch = setCookies.join("; ").match(/nafaes_mgr_sid=([a-f0-9]{64})/i);
  assert.ok(sessionMatch, "manager login did not issue a Manager session cookie");
  cookie = "nafaes_mgr_sid=" + sessionMatch[1];

  const session = await json("/api/manager/session", "manager session");
  assert.equal(session.authenticated, true);

  const marker = "LOADTEST-" + runId;
  const customerQuery = new URLSearchParams({ search: marker, page: "1", size: "50", sort: "created" });
  const firstCustomers = await json("/api/manager/customers?" + customerQuery, "first customer page");
  assert.equal(firstCustomers.total, 10000);
  assert.equal(firstCustomers.rows.length, 50);

  customerQuery.set("page", "200");
  const lastCustomers = await json("/api/manager/customers?" + customerQuery, "last customer page");
  assert.equal(lastCustomers.total, 10000);
  assert.equal(lastCustomers.rows.length, 50);
  const firstCustomerIds = new Set(firstCustomers.rows.map((row) => Number(row.id)));
  assert.ok(lastCustomers.rows.every((row) => !firstCustomerIds.has(Number(row.id))),
    "first and last customer pages overlap");

  const firstCustomerId = Number(firstCustomers.rows[0].id);
  const profile = await json(
    "/api/manager/customers/" + firstCustomerId + "?page=1&size=50",
    "customer profile and history"
  );
  assert.equal(Number(profile.customer.id), firstCustomerId);
  assert.equal(Number(profile.transactionTotal), 10);
  assert.equal(profile.transactions.length, 10);

  const transactionQuery = new URLSearchParams({
    from: run.from_date,
    to: run.to_date,
    search: marker,
    page: "1",
    size: "100",
  });
  const firstTransactions = await json("/api/manager/transactions?" + transactionQuery, "first transaction page");
  assert.equal(firstTransactions.total, 100000);
  assert.equal(firstTransactions.rows.length, 100);

  transactionQuery.set("page", "1000");
  const lastTransactions = await json("/api/manager/transactions?" + transactionQuery, "last transaction page");
  assert.equal(lastTransactions.total, 100000);
  assert.equal(lastTransactions.rows.length, 100);
  const firstTransactionIds = new Set(firstTransactions.rows.map((row) => Number(row.id)));
  assert.ok(lastTransactions.rows.every((row) => !firstTransactionIds.has(Number(row.id))),
    "first and last transaction pages overlap");

  // Calculate expected totals from the same public dataset rules, not from
  // the API response, then compare them to the actual Worker endpoint.
  let expectedPurchases = 0;
  let expectedPurchaseRefunds = 0;
  for (let seq = 1; seq <= 10000; seq++) {
    const points = 20 + (seq % 15) * 10;
    expectedPurchases += 8 * points / 10;
    if (seq % 3 === 0) expectedPurchaseRefunds += points / 10;
  }
  approx(firstTransactions.totals.gross_purchases, expectedPurchases, "filtered purchase total");
  approx(firstTransactions.totals.purchase_refunds, expectedPurchaseRefunds, "filtered purchase refund total");

  const from = run.from_date;
  const to = run.to_date;
  const overview = await json(
    "/api/manager/overview?" + new URLSearchParams({ from, to }),
    "manager overview"
  );
  assert.ok(Number(overview.customers) >= 10000);
  assert.ok(Number(overview.purchase_count) >= 80000);

  const analytics = await json(
    "/api/manager/analytics?" + new URLSearchParams({ from, to }),
    "manager analytics"
  );
  assert.equal(analytics.rows.length, 30);
  const chartPurchases = analytics.rows.reduce((sum, row) => sum + Number(row.purchases), 0);
  assert.ok(chartPurchases + 0.01 >= expectedPurchases);

  const integrity = await json("/api/manager/integrity", "read-only data integrity scan");
  assert.equal(Number(integrity.summary.inconsistent_customer_count), 0);
  assert.equal(Number(integrity.summary.invalid_transaction_count), 0);
  assert.equal(Number(integrity.summary.potential_duplicate_phone_group_count), 0);
  assert.equal(Number(integrity.summary.duplicate_reversal_reference_count), 0);
  assert.ok(Number(integrity.summary.customers_scanned) >= 10000);

  process.stdout.write(JSON.stringify({
    result: "PASS",
    website: baseUrl.origin,
    database: "staging database verified",
    run_id: runId,
    seeded_customers: Number(run.actual_customers),
    seeded_transactions: Number(run.actual_transactions),
    transaction_types: byType,
    metrics: measurements,
    integrity: integrity.summary,
    note: "HTTP end-to-end verification of the deployed Worker and its live database. Browser rendering and browser memory require the manual checklist.",
  }, null, 2) + "\n");
} catch (error) {
  process.stderr.write("Website load test failed: " + error.message + "\n");
  process.exitCode = 1;
} finally {
  if (cookie) {
    await fetch(new URL("/api/manager/logout", baseUrl), {
      method: "POST",
      headers: { Cookie: cookie, Accept: "application/json" },
      signal: AbortSignal.timeout(10000),
    }).catch(() => {});
  }
  await db.end().catch(() => {});
}
