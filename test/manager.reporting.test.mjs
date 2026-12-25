import test from "node:test";
import assert from "node:assert/strict";
import { handleManager, toCsv } from "../src/manager.js";
import { toXlsx } from "../src/export-formats.js";

const token = "a".repeat(64);
const cookie = { Cookie: "nafaes_mgr_sid=" + token };
const responseJson = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers });
const baseDeps = {
  env: {},
  sql: async () => [],
  json: responseJson,
  html: (body) => new Response(body),
  csv: (body, name) => new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="' + name + '"' } }),
};

test("CSV output includes UTF-8 BOM, quotes fields, and neutralizes formula-like text", () => {
  const output = toCsv(["Name", "Note", "Amount"], [["=HYPERLINK(\"https://bad\")", 'Say "hello", now', 12.5]]);
  assert.ok(output.startsWith("\uFEFF"));
  assert.ok(output.includes('"\'=HYPERLINK(""https://bad"")"'));
  assert.ok(output.includes('"Say ""hello"", now"'));
  assert.ok(output.endsWith('"12.5"\r\n'));
});

test("new Manager APIs remain unavailable to anonymous and cashier sessions", async () => {
  const paths = [
    "/api/manager/transactions",
    "/api/manager/integrity",
    "/api/manager/analytics?from=2026-12-01&to=2026-12-15",
    "/api/manager/export/customers",
  ];
  for (const path of paths) {
    const res = await handleManager(new Request("https://shop.test" + path), baseDeps);
    assert.equal(res.status, 401, path);
  }
  const cashier = await handleManager(
    new Request("https://shop.test/api/manager/transactions", {
      headers: { Cookie: "nafaes_staff_sid=" + token },
    }),
    baseDeps
  );
  assert.equal(cashier.status, 401);
});

test("overview rejects invalid and excessive ranges before running report SQL", async () => {
  const calls = [];
  const sql = async (query, params) => {
    calls.push({ query, params });
    if (query.includes("FROM manager_sessions")) return [{ valid: 1 }];
    throw new Error("Overview SQL must not run for invalid date ranges.");
  };
  for (const range of [
    "from=2026-02-30&to=2026-03-01",
    "from=2025-01-01&to=2026-12-15",
  ]) {
    const res = await handleManager(
      new Request("https://shop.test/api/manager/overview?" + range, { headers: cookie }),
      { ...baseDeps, sql }
    );
    assert.equal(res.status, 400);
  }
  assert.equal(calls.length, 2);
});

test("transaction filters are parameterized and ledger ordering is deterministic", async () => {
  const calls = [];
  const sql = async (query, params = []) => {
    calls.push({ query, params });
    if (query.includes("FROM manager_sessions")) return [{ valid: 1 }];
    if (query.includes("COUNT(*)::bigint AS total")) {
      return [{ total: "1", eligible_purchases: "25.00", eligible_purchase_refunds: "0", redemptions: "0", reversed_redemptions: "0" }];
    }
    if (query.includes("FROM transactions t") && query.includes("LIMIT")) {
      return [{ id: 77, tx_type: "REFUND", original_tx_type: "EARN", reference_tx_id: 61 }];
    }
    throw new Error("Unexpected SQL: " + query);
  };
  const search = "x%' OR TRUE --";
  const params = new URLSearchParams({
    from: "2026-12-01",
    to: "2026-12-15",
    type: "EARN",
    search,
    customer_id: "9",
    transaction_id: "77",
    original_transaction_id: "61",
    page: "2",
    size: "25",
  });
  const res = await handleManager(
    new Request("https://shop.test/api/manager/transactions?" + params, { headers: cookie }),
    { ...baseDeps, sql }
  );
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.rows[0].reference_tx_id, 61);
  assert.equal(data.page, 2);
  assert.equal(data.size, 25);
  const rowQuery = calls.find((call) => call.query.includes("FROM transactions t") && call.query.includes("LIMIT"));
  assert.ok(rowQuery.query.includes("ORDER BY t.created_at DESC,t.id DESC"));
  assert.equal(rowQuery.query.includes("LIMIT $9 OFFSET $10"), true);
  assert.ok(!rowQuery.query.includes(search));
  assert.ok(rowQuery.params.includes(search.replace(/[%_\\]/g, "\\$&")));
  assert.deepEqual(rowQuery.params.slice(-2), [25, 25]);
});

test("transaction ledger accepts an independent inclusive from or to date bound", async () => {
  const calls = [];
  const sql = async (query, params = []) => {
    calls.push({ query, params });
    if (query.includes("FROM manager_sessions")) return [{ valid: 1 }];
    if (query.includes("COUNT(*)::bigint AS total")) {
      return [{ total: "0", eligible_purchases: "0", eligible_purchase_refunds: "0", redemptions: "0", reversed_redemptions: "0" }];
    }
    if (query.includes("FROM transactions t") && query.includes("LIMIT")) return [];
    throw new Error("Unexpected SQL: " + query);
  };

  for (const [filter, expectedClause, unexpectedClause] of [
    ["from=2026-12-15", "t.created_at >=", "t.created_at <"],
    ["to=2026-12-15", "t.created_at <", "t.created_at >="],
  ]) {
    calls.length = 0;
    const res = await handleManager(
      new Request("https://shop.test/api/manager/transactions?" + filter, { headers: cookie }),
      { ...baseDeps, env: { BUSINESS_TZ: "UTC" }, sql }
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.deepEqual(data.rows, []);
    assert.equal(data.total, 0);
    const rowQuery = calls.find((call) => call.query.includes("FROM transactions t") && call.query.includes("LIMIT"));
    assert.ok(rowQuery.query.includes(expectedClause));
    assert.ok(!rowQuery.query.includes(unexpectedClause));
    assert.ok(rowQuery.params.includes("2026-12-15"));
  }
});

test("all export formats create one REPORT_EXPORT audit row with the exact format", async () => {
  for (const format of ["csv","xlsx","pdf"]) {
    const calls = [];
    const sql = async (statement, params = []) => {
      calls.push({statement,params});
      if (statement.includes("FROM manager_sessions")) return [{ valid: 1 }];
      if (statement.includes("GROUP BY tier")) return [
        { tier: "برونزي", customers: 2 },
        { tier: "فضي", customers: 1 },
      ];
      if (statement.includes("INSERT INTO manager_audit_events")) return [];
      throw new Error("Unexpected SQL: " + statement);
    };
    const response = await handleManager(
      new Request("https://shop.test/api/manager/export/tiers?format=" + format, { headers: cookie }),
      { ...baseDeps, sql }
    );
    assert.equal(response.status,200,format);
    const audit = calls.find((call) => call.statement.includes("INSERT INTO manager_audit_events"));
    assert.ok(audit,format + " must create an export audit event");
    assert.match(audit.statement,/REPORT_EXPORT/);
    assert.equal(audit.params[0],"tiers");
    assert.equal(audit.params[3],format.toUpperCase());
    assert.equal(calls.filter((call)=>call.statement.includes("INSERT INTO manager_audit_events")).length,1);
    if (format === "pdf") {
      const report = await response.json();
      assert.equal(report.report_type,"tiers");
    } else {
      const bytes = await response.arrayBuffer();
      assert.ok(bytes.byteLength > 0);
    }
  }
});

test("manager voucher filtering returns per-status counts and remaining voucher liability", async () => {
  const sql = async (statement, params = []) => {
    if (statement.includes("FROM manager_sessions")) return [{ valid: 1 }];
    if (statement.includes("COUNT(*) FILTER (WHERE v.status='AVAILABLE')")) return [{
      total_vouchers: "3",available_vouchers: "1",partially_used_vouchers: "1",
      redeemed_vouchers: "1",cancelled_vouchers: "0",issued_face_value: "300.00",
      outstanding_value: "125.00",consumed_or_cancelled_value: "175.00"
    }];
    if (statement.includes("COUNT(*)::bigint AS total")) return [{ total: "3" }];
    if (statement.includes("FROM vouchers v JOIN customers c")) return [
      { id:"a",voucher_code:"NFD-TEST-1",remaining_value_lyd:"25.00",status:"PARTIALLY_USED" }
    ];
    throw new Error("Unexpected SQL: "+statement);
  };
  const response = await handleManager(
    new Request("https://shop.test/api/manager/vouchers?from=2027-01-01&to=2027-01-31&search=NFD", {headers:cookie}),
    {...baseDeps,sql}
  );
  assert.equal(response.status,200);
  const data=await response.json();
  assert.equal(data.total,3);
  assert.equal(Number(data.summary.available_vouchers),1);
  assert.equal(Number(data.summary.partially_used_vouchers),1);
  assert.equal(Number(data.summary.redeemed_vouchers),1);
  assert.equal(Number(data.summary.outstanding_value),125);
  assert.equal(data.rows.length,1);
});

test("integrity check is read-only and reports every duplicate phone group", async () => {
  const statements = [];
  const sql = async (query) => {
    statements.push(query.trim());
    if (query.includes("FROM manager_sessions")) return [{ valid: 1 }];
    if (query.includes("WITH ledger")) return [];
    if (query.includes("SELECT t.id AS transaction_id")) return [];
    if (query.includes("SELECT id,full_name,phone")) {
      return [
        { id: 1, full_name: "A", phone: "0911234567" },
        { id: 2, full_name: "B", phone: "+218911234567" },
      ];
    }
    if (query.includes("GROUP BY reference_tx_id")) return [];
    throw new Error("Unexpected SQL: " + query);
  };
  const res = await handleManager(
    new Request("https://shop.test/api/manager/integrity", { headers: cookie }),
    { ...baseDeps, sql }
  );
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.mode, "read-only");
  assert.equal(data.summary.potential_duplicate_phone_group_count, 1);
  assert.equal(data.duplicate_phone_groups[0].customers.length, 2);
  assert.ok(data.checked_at);
  assert.ok(statements.every((statement) => /^SELECT|^WITH/.test(statement)));
  assert.ok(statements.every((statement) => !/^(INSERT|UPDATE|DELETE|ALTER|DROP)/i.test(statement)));
});

test("customer CSV export is audited without storing customer search text", async () => {
  const calls = [];
  const sql = async (query, params = []) => {
    calls.push({ query, params });
    if (query.includes("FROM manager_sessions")) return [{ valid: 1 }];
    if (query.includes("COUNT(*)::bigint AS total FROM customers")) return [{ total: "1" }];
    if (query.includes("SELECT c.id,c.full_name,c.created_at")) {
      return [{ id: 3, full_name: "=Formula Name", phone: "0910000003", created_at: "2026-12-12T10:00:00Z", tier: "برونزي", points: 5, total_spent_lyd: "5.00", qr_status: "ACTIVE" }];
    }
    if (query.includes("INSERT INTO manager_audit_events")) return [];
    throw new Error("Unexpected SQL: " + query);
  };
  let csvName = "";
  const csv = (body, name) => {
    csvName = name;
    return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8" } });
  };
  const search = "=private-query";
  const res = await handleManager(
    new Request("https://shop.test/api/manager/export/customers?from=2026-12-01&to=2026-12-15&search=" + encodeURIComponent(search), { headers: cookie }),
    { ...baseDeps, sql, csv }
  );
  assert.equal(res.status, 200);
  assert.match(csvName, /^nafaes-customers-\d{4}-\d{2}-\d{2}\.csv$/);
  const bytes = new Uint8Array(await res.arrayBuffer());
  assert.deepEqual(Array.from(bytes.slice(0,3)), [0xef,0xbb,0xbf]);
  const body = new TextDecoder().decode(bytes.slice(3));
  assert.ok(body.includes("'=Formula Name"));
  const audit = calls.find((call) => call.query.includes("INSERT INTO manager_audit_events"));
  assert.ok(audit);
  assert.equal(audit.params[0], "customers");
  assert.equal(audit.params[1].includes(search), false);
  assert.equal(audit.params[2], 1);
  assert.equal(JSON.parse(audit.params[1]).export_format, "csv");
});


test("XLSX workbook is a valid RTL Open XML archive and keeps text out of formulas", () => {
  const bytes = toXlsx(
    ["رقم العميل", "الاسم", "الإنفاق المسجل"],
    [[12, "=HYPERLINK(\"https://example.test\")", "125.50"]]
  );
  assert.deepEqual(Array.from(bytes.slice(0, 4)), [0x50, 0x4b, 0x03, 0x04]);

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const entries = new Map();
  let offset = 0;
  while (view.getUint32(offset, true) === 0x04034b50) {
    const size = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength));
    const dataStart = nameStart + nameLength + extraLength;
    entries.set(name, decoder.decode(bytes.subarray(dataStart, dataStart + size)));
    offset = dataStart + size;
  }

  assert.ok(entries.has("[Content_Types].xml"));
  assert.ok(entries.has("xl/workbook.xml"));
  const sheet = entries.get("xl/worksheets/sheet1.xml");
  assert.match(sheet, /rightToLeft="1"/);
  assert.match(sheet, /تقرير|رقم العميل/);
  assert.match(sheet, /t="inlineStr"/);
  assert.doesNotMatch(sheet, /<f[ >]/);
  assert.match(entries.get("[Content_Types].xml"), /spreadsheetml\.sheet/);
});

test("XLSX and PDF exports return their correct formats and audit the requested format", async () => {
  for (const format of ["xlsx", "pdf"]) {
    const calls = [];
    const sql = async (query, params = []) => {
      calls.push({ query, params });
      if (query.includes("FROM manager_sessions")) return [{ valid: 1 }];
      if (query.includes("COUNT(*)::bigint AS total FROM customers")) return [{ total: "1" }];
      if (query.includes("SELECT c.id,c.full_name,c.created_at")) {
        return [{
          id: 3, full_name: "عميل تجريبي", created_at: "2026-12-12T10:00:00Z",
          tier: "برونزي", points: 5, total_spent_lyd: "5.00", qr_status: "ACTIVE"
        }];
      }
      if (query.includes("INSERT INTO manager_audit_events")) return [];
      throw new Error("Unexpected SQL: " + query);
    };
    const url = "https://shop.test/api/manager/export/customers?from=2026-12-01&to=2026-12-15&format=" + format;
    const res = await handleManager(new Request(url, { headers: cookie }), { ...baseDeps, sql });
    assert.equal(res.status, 200);

    const audit = calls.find((call) => call.query.includes("INSERT INTO manager_audit_events"));
    assert.ok(audit);
    assert.equal(JSON.parse(audit.params[1]).export_format, format);
    assert.equal(audit.params[2], 1);

    if (format === "xlsx") {
      assert.match(res.headers.get("Content-Type"), /spreadsheetml\.sheet/);
      assert.match(res.headers.get("Content-Disposition"), /\.xlsx/);
      const bytes = new Uint8Array(await res.arrayBuffer());
      assert.deepEqual(Array.from(bytes.slice(0, 4)), [0x50, 0x4b, 0x03, 0x04]);
    } else {
      const report = await res.json();
      assert.equal(report.report_type, "customers");
      assert.deepEqual(report.headers, ["المتجر","هاتف المتجر","العنوان","رقم العميل","الاسم","تاريخ التسجيل","المستوى","النقاط الحالية","المشتريات المؤهلة للولاء المسجلة","حالة QR"]);
      assert.equal(report.rows[0][4], "عميل تجريبي");
    }
  }
});
