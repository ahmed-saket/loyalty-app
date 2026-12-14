import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withPwaShell } from "../src/pwa.js";
import { renderCustomerPage, renderRegistrationPage, renderStaffPage } from "../src/ui.js";

test("shared PWA shell is attached to customer, registration, cashier and manager pages", () => {
  const pages = [
    renderCustomerPage({ brandName: "نفائس الدار", currency: "د.ل" }),
    renderRegistrationPage({ brandName: "نفائس الدار", currency: "د.ل" }),
    renderStaffPage({ brandName: "نفائس الدار", currency: "د.ل" }),
    '<!doctype html><html><head><title>Manager</title></head><body><main>Manager</main></body></html>'
  ];

  for (const page of pages) {
    const enhanced = withPwaShell(page);
    assert.ok(enhanced.includes('<link rel="manifest" href="/manifest.webmanifest">'));
    assert.ok(enhanced.includes('name="theme-color" content="#251a12"'));
    assert.ok(enhanced.includes('navigator.serviceWorker.register("/sw.js"'));
    assert.ok(enhanced.includes('href="/manager"'));
    assert.ok(enhanced.includes('id="pwa-install-button"'));
    assert.ok(enhanced.indexOf('rel="manifest"') < enhanced.indexOf("</head>"));
    assert.ok(enhanced.indexOf('data-pwa-runtime') < enhanced.indexOf("</body>"));
    const runtime = enhanced.match(/<script data-pwa-runtime>([\\s\\S]*?)<\\/script>/)?.[1] || "";
    assert.ok(runtime.length > 0, "PWA runtime script must be present");
    assert.doesNotThrow(() => new Function(runtime), "PWA runtime script must be valid JavaScript");
    assert.equal(withPwaShell(enhanced), enhanced, "PWA shell injection must be idempotent");
  }
});

test("PWA manifest defines one Arabic standalone application with the shop logo", () => {
  const manifest = JSON.parse(readFileSync(new URL("../static/manifest.webmanifest", import.meta.url), "utf8"));
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.lang, "ar");
  assert.equal(manifest.dir, "rtl");
  assert.ok(manifest.icons.some((icon) => icon.src === "/logo.jpg" && icon.sizes === "192x192"));
  assert.ok(manifest.icons.some((icon) => icon.src === "/logo.jpg" && icon.sizes === "512x512"));
});

test("service worker keeps dynamic pages network-only and does not cache API responses", () => {
  const worker = readFileSync(new URL("../static/sw.js", import.meta.url), "utf8");
  assert.match(worker, /url\.pathname\.startsWith\("\/api\/"\)/);
  assert.match(worker, /request\.mode === "navigate"/);
  assert.match(worker, /fetch\(request\)\.catch/);
  assert.match(worker, /CACHEABLE_STATIC_PATHS/);
  assert.doesNotMatch(worker, /cache\.put\(request/);
});

test("offline fallback explains that account and transaction pages require connectivity", () => {
  const offline = readFileSync(new URL("../static/offline.html", import.meta.url), "utf8");
  assert.match(offline, /لا يوجد اتصال بالإنترنت/);
  assert.match(offline, /تحتاج صفحات العملاء والكاشير والإدارة إلى اتصال/);
});
