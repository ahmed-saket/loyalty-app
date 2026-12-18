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

test("campaign table distinguishes campaign preparation from actual push delivery", () => {
  assert.match(html, /COMPLETED: "اكتمل تجهيز الإرسال"/);
  assert.match(html, /PROCESSING: "جارٍ تجهيز المستلمين"/);
  assert.match(html, /إجمالي الإشعارات/);
  assert.match(html, /بانتظار أو قيد الإرسال/);
  assert.match(html, /tableCell\(num\(x\.total\)\),tableCell\(num\(x\.pending\)\)/);
});
