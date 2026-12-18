import test from "node:test";
import assert from "node:assert/strict";
import { handleManager } from "../src/manager.js";
import { withPwaShell } from "../src/pwa.js";

const deps = { env: {}, sql: async () => [], json: (d, s = 200) => new Response(JSON.stringify(d), { status: s }) };

test("manager APIs reject anonymous, cashier and expired sessions", async () => {
  for (const Cookie of ["", "nafaes_staff_sid=" + "a".repeat(64), "nafaes_mgr_sid=" + "a".repeat(64)]) {
    for (const p of ["session", "overview", "customers", "customers/1"]) {
      const res = await handleManager(new Request("https://x/api/manager/" + p, { headers: { Cookie } }), deps);
      assert.equal(res.status, 401);
    }
  }
});


test("manager dashboard uses the shared shop logo asset", async () => {
  const res = await handleManager(
    new Request("https://x/manager"),
    { ...deps, html: (value) => new Response(withPwaShell(value), { headers: { "Content-Type": "text/html; charset=utf-8" } }) }
  );
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes('<img src="/logo.jpg"'));
  assert.ok(html.includes('<link rel="manifest" href="/manifest.webmanifest">'));
  assert.ok(html.includes('<script data-pwa-runtime>'));
  assert.ok(html.includes('aria-label="التنقل بين أقسام التطبيق"'));

  const scriptStart = html.indexOf("<script>");
  const scriptEnd = html.indexOf("</script>", scriptStart);
  assert.ok(scriptStart >= 0 && scriptEnd > scriptStart, "manager script must be present");
  const managerScript = html.slice(scriptStart + "<script>".length, scriptEnd);
  assert.doesNotThrow(() => new Function(managerScript), "manager dashboard script must be valid JavaScript");
  assert.ok(managerScript.includes("async function api(path, options = {})"));
  assert.ok(managerScript.includes('credentials: "same-origin"'));
  assert.ok(managerScript.includes('headers.set("Accept", "application/json")'));
  assert.ok(managerScript.includes("responseText = await response.text()"));
  assert.ok(managerScript.includes("error.status = response.status"));
  assert.ok(managerScript.includes("transactionPage"));
  assert.ok(managerScript.includes("load-more-transactions"));
  assert.ok(managerScript.includes("timeZone:TZ"));
  assert.ok(managerScript.includes("api(\"session\").then(start).catch"));
});

test("campaign API separates all notification records from messages still awaiting or in delivery", async () => {
  const calls = [];
  const sql = async (query, params = []) => {
    calls.push({ query, params });
    if (query.includes("FROM manager_sessions")) return [{ valid: 1 }];
    if (query.includes("FROM notification_campaigns c")) {
      return [{
        id: 7, title: "Test campaign", status: "COMPLETED",
        total: 5, pending: 1, accepted: 3, failed: 1,
      }];
    }
    throw new Error("Unexpected SQL: " + query);
  };
  const res = await handleManager(
    new Request("https://x/api/manager/engagement/campaigns", {
      headers: { Cookie: "nafaes_mgr_sid=" + "d".repeat(64) },
    }),
    { ...deps, sql }
  );
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.campaigns[0].total, 5);
  assert.equal(data.campaigns[0].pending, 1);
  assert.equal(data.campaigns[0].accepted, 3);
  assert.equal(data.campaigns[0].failed, 1);
  const campaignQuery = calls.find((call) => call.query.includes("FROM notification_campaigns c"));
  assert.match(campaignQuery.query, /COUNT\(\*\)::int AS total/);
  assert.match(campaignQuery.query, /status IN \('PENDING','SENDING'\)/);
  assert.match(campaignQuery.query, /status='ACCEPTED'/);
  assert.match(campaignQuery.query, /status='FAILED'/);
});

test("manager customer pagination returns the true total even when the requested page is empty", async () => {
  const calls = [];
  const sql = async (query, params = []) => {
    calls.push({ query, params });
    if (query.includes("FROM manager_sessions")) return [{ valid: 1 }];
    if (query.includes("COUNT(*)::bigint AS total FROM customers c")) return [{ total: 31 }];
    if (query.startsWith("SELECT c.id")) return [];
    throw new Error("Unexpected SQL: " + query);
  };
  const res = await handleManager(
    new Request("https://x/api/manager/customers?page=2&size=25", {
      headers: { Cookie: "nafaes_mgr_sid=" + "a".repeat(64) },
    }),
    { ...deps, sql }
  );
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { rows: [], total: 31, page: 2, size: 25 });
  const pageQuery = calls.find((call) => call.query.startsWith("SELECT c.id"));
  assert.deepEqual(pageQuery.params, [null, null, 25, 25]);
});

test("manager customer history is paginated and ordered by timestamp", async () => {
  const calls = [];
  const customer = { id: 7, full_name: "Test", points: 10 };
  const sql = async (query, params = []) => {
    calls.push({ query, params });
    if (query.includes("FROM manager_sessions")) return [{ valid: 1 }];
    if (query.startsWith("SELECT c.id")) return [customer];
    if (query.includes("MAX(t.created_at)")) return [{ gross_purchases: "100.00", purchase_refunds: "0", net_purchases: "100.00", redemptions: "0", last_activity: null }];
    if (query.includes("COUNT(*)::bigint AS total FROM transactions")) return [{ total: 75 }];
    if (query.includes("FROM transactions WHERE customer_id=$1 ORDER BY")) return [{ id: 51, tx_type: "EARN" }];
    throw new Error("Unexpected SQL: " + query);
  };
  const res = await handleManager(
    new Request("https://x/api/manager/customers/7?page=2&size=25", {
      headers: { Cookie: "nafaes_mgr_sid=" + "b".repeat(64) },
    }),
    { ...deps, sql }
  );
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.customer.id, 7);
  assert.equal(data.transactionTotal, 75);
  assert.equal(data.transactionPage, 2);
  assert.equal(data.transactionSize, 25);
  assert.equal(data.transactions.length, 1);
  const transactionQuery = calls.find((call) => call.query.includes("FROM transactions WHERE customer_id=$1 ORDER BY"));
  assert.ok(transactionQuery.query.includes("ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3"));
  assert.deepEqual(transactionQuery.params, [7, 25, 25]);
});

test("manager overview rejects impossible calendar dates before querying report data", async () => {
  const sql = async (query) => query.includes("FROM manager_sessions") ? [{ valid: 1 }] : [];
  const res = await handleManager(
    new Request("https://x/api/manager/overview?from=2026-02-30&to=2026-03-02", {
      headers: { Cookie: "nafaes_mgr_sid=" + "c".repeat(64) },
    }),
    { ...deps, sql }
  );
  assert.equal(res.status, 400);
});

test("manager page renders the configured business timezone", async () => {
  const res = await handleManager(
    new Request("https://x/manager"),
    {
      ...deps,
      env: { BUSINESS_TZ: "Asia/Tokyo" },
      html: (value) => new Response(value, { headers: { "Content-Type": "text/html; charset=utf-8" } }),
    }
  );
  assert.match(await res.text(), /TZ="Asia\/Tokyo"/);
});
