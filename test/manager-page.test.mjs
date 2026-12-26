import test from "node:test";
import assert from "node:assert/strict";
import { renderManagerPage } from "../src/manager-page.js";

const html = renderManagerPage("د.ل", "Africa/Tripoli");

test("empty manager accounts get a first-customer onboarding action", () => {
  assert.match(html, /id="overview-empty" class="onboarding-card" hidden/);
  assert.match(html, /function renderFirstCustomerStep\(\)/);
  assert.match(html, /ابدأ بتسجيل أول عميل/);
  assert.match(html, /window\.location\.href = "\/internal\/register"/);
});

test("large dashboard numbers are compact but retain full hover values", () => {
  assert.match(html, /notation: Math\.abs\(n\) >= 1000 \? "compact" : "standard"/);
  assert.match(html, /const fullNum = \(value\)/);
  assert.match(html, /title='\" \+ esc\(full\)/);
  assert.match(html, /title='\" \+ esc\(fullNum\(row\[s\.key\]\)\)/);
});

test("zero-only chart series render a message instead of an empty SVG", () => {
  assert.match(html, /const hasValues = Array\.isArray\(rows\)/);
  assert.match(html, /if \(!hasValues\).*لا توجد قيم مسجلة لهذا المؤشر/);
});

test("dashboard cards can shrink and wrap long values on narrow screens", () => {
  assert.match(html, /\.kpi\{min-width:0;/);
  assert.match(html, /overflow-wrap:anywhere;word-break:break-word/);
  assert.match(html, /minmax\(min\(100%,160px\),1fr\)/);
});

test("manager reports use chunked Android transfers and retain compatibility fallbacks", () => {
  assert.ok(html.includes("AndroidDownloads.beginReportTransfer"));
  assert.ok(html.includes("ensureNativeReportStoragePermission"));
  assert.ok(html.includes("bridge.ensureReportStoragePermission()"));
  assert.ok(html.includes("__nafaesReportStoragePermissionResult"));
  assert.ok(html.includes("إصدار التطبيق الحالي لا يدعم حفظ التقارير بشكل آمن"));
  assert.ok(html.includes("window.AndroidApp"));
  assert.ok(html.includes("bridge.appendReportTransferChunk(transferId, base64Chunk)"));
  assert.ok(html.includes("bridge.finishReportTransfer(transferId)"));
  assert.ok(html.includes("const chunkSize = 48 * 1024"));
  assert.ok(html.includes("blob.slice(offset, offset + chunkSize).arrayBuffer()"));
  assert.ok(html.includes("AndroidDownloads.saveBase64File"));
  assert.ok(html.includes("reader.readAsDataURL(blob)"));
  assert.ok(html.includes("window.setTimeout(() => URL.revokeObjectURL(url), 60000)"));
});

test("mobile manager tabs scroll horizontally and report buttons fit narrow screens", () => {
  assert.ok(html.includes(".tabs{display:flex;flex-wrap:nowrap;gap:6px;overflow-x:auto"));
  assert.ok(html.includes(".report-formats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))"));
});

test("manager reports download CSV, XLSX and real PDF files without opening print dialogs", () => {
  assert.ok(html.includes('data-format="csv"'));
  assert.ok(html.includes('data-format="xlsx"'));
  assert.ok(html.includes('data-format="pdf"'));
  assert.ok(html.includes('data-tab="vouchers"'));
  assert.ok(html.includes('data-export="vouchers"'));
  assert.ok(html.includes('actual_net_sales'));
  assert.ok(html.includes('eligible_purchase_value'));
  assert.ok(html.includes('eligible_purchase_refunds'));
  assert.equal(html.includes('"purchase_refunds"'), false);
  assert.ok(html.includes('<script src="/report-export.js"></script>'));
  assert.ok(html.includes("NafaisReportExport.createPdfBlob"));
  assert.equal(html.includes("window.print()"), false);
  assert.equal(html.includes("printCurrentPage"), false);
  assert.equal(html.includes("طباعة / PDF"), false);
  assert.equal(html.includes("@media print"), false);
});
