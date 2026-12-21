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

test("manager reports use the native Android download bridge and retain browser downloads", () => {
  assert.match(html, /AndroidDownloads\\.saveBase64File/);
  assert.match(html, /reader\\.readAsDataURL\\(blob\\)/);
  assert.match(html, /setTimeout\\(\\(\\) => URL\\.revokeObjectURL\\(url\\), 60000\\)/);
});

test("mobile manager tabs scroll horizontally and report buttons fit narrow screens", () => {
  assert.match(html, /\\.tabs\\{display:flex;flex-wrap:nowrap;gap:6px;overflow-x:auto/);
  assert.match(html, /\\.report-actions\\{grid-template-columns:repeat\\(2,minmax\\(0,1fr\\)\\)/);
});
