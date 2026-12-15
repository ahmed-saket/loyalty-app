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

  const customerPage = withPwaShell(pages[0]);
  assert.equal(customerPage.split('href="/register"').length - 1, 1,
    "registration navigation should appear only once in the shared dock");
  assert.equal(customerPage.split('href="/staff"').length - 1, 1,
    "cashier navigation should appear only once in the shared dock");
  assert.equal(pages[0].split('class="nav-row no-print"').length - 1, 0,
    "customer page must not duplicate the shared bottom navigation");

  const registrationPage = withPwaShell(pages[1]);
  const cashierPage = withPwaShell(pages[2]);
  for (const [pageName, renderedPage] of [
    ["registration", registrationPage],
    ["cashier", cashierPage]
  ]) {
    assert.equal(renderedPage.split('href="/"').length - 1, 1,
      pageName + " page should link to the customer card only through the shared dock");
    assert.equal(renderedPage.split('href="/register"').length - 1, 1,
      pageName + " page should contain only the shared registration navigation item");
    assert.equal(renderedPage.split('href="/staff"').length - 1, 1,
      pageName + " page should contain only the shared cashier navigation item");
    assert.equal(renderedPage.split('href="/manager"').length - 1, 1,
      pageName + " page should contain only one manager navigation item");
  }

  assert.equal((pages[1].match(/<a\\b[^>]*href=["']\\//g) || []).length, 0,
    "registration page must not create its own in-page section navigation");
  assert.equal((pages[2].match(/<a\\b[^>]*href=["']\\//g) || []).length, 0,
    "cashier page must not create its own in-page section navigation");
  assert.ok(pages[2].includes('id="session-timer-label"'),
    "cashier session timer must remain available");
  assert.ok(pages[2].includes('aria-live="polite"'),
    "cashier session timer should announce status accessibly");

  for (const page of pages) {
    const enhanced = withPwaShell(page);
    assert.ok(enhanced.includes('<link rel="manifest" href="/manifest.webmanifest">'));
    assert.ok(enhanced.includes('name="theme-color" content="#251a12"'));
    assert.ok(enhanced.includes('href="/pwa-icon.svg"'));
    assert.ok(enhanced.includes('navigator.serviceWorker.register("/sw.js"'));
    assert.ok(enhanced.includes('href="/manager"'));
    assert.ok(enhanced.includes('id="pwa-install-button"'));
    assert.ok(enhanced.includes('aria-label="التنقل بين أقسام التطبيق"'));
    assert.ok(enhanced.indexOf('rel="manifest"') < enhanced.indexOf("</head>"));
    assert.ok(enhanced.indexOf('data-pwa-runtime') < enhanced.indexOf("</body>"));

    const runtime = enhanced.match(/<script data-pwa-runtime>([\s\S]*?)<\/script>/)?.[1] || "";
    assert.ok(runtime.length > 0, "PWA runtime script must be present");
    assert.doesNotThrow(() => new Function(runtime), "PWA runtime script must be valid JavaScript");
    assert.equal(withPwaShell(enhanced), enhanced, "PWA shell injection must be idempotent");
  }
});

test("PWA manifest defines one Arabic standalone application with exact square app icons and shortcuts", () => {
  const manifest = JSON.parse(readFileSync(new URL("../static/manifest.webmanifest", import.meta.url), "utf8"));
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.lang, "ar");
  assert.equal(manifest.dir, "rtl");
  assert.equal(manifest.prefer_related_applications, false);
  assert.ok(manifest.icons.some((icon) => icon.src === "/pwa-icon-192.svg" && icon.sizes === "192x192"));
  assert.ok(manifest.icons.some((icon) => icon.src === "/pwa-icon.svg" && icon.sizes === "512x512"));
  assert.deepEqual(manifest.shortcuts.map((shortcut) => shortcut.url), ["/register", "/staff", "/manager"]);

  const icon192 = readFileSync(new URL("../static/pwa-icon-192.svg", import.meta.url), "utf8");
  const icon512 = readFileSync(new URL("../static/pwa-icon.svg", import.meta.url), "utf8");
  assert.match(icon192, /<svg[^>]+width="192"[^>]+height="192"/);
  assert.match(icon512, /<svg[^>]+width="512"[^>]+height="512"/);
  assert.ok(icon512.includes("data:image/jpeg;base64,"));
});

test("service worker keeps dynamic pages network-only and does not cache API responses", () => {
  const worker = readFileSync(new URL("../static/sw.js", import.meta.url), "utf8");
  assert.ok(worker.includes('if (url.pathname.startsWith("/api/")) return;'));
  assert.ok(worker.includes('if (request.mode === "navigate")'));
  assert.ok(worker.includes('fetch(request).catch'));
  assert.ok(worker.includes('"/pwa-icon-192.svg"'));
  assert.ok(worker.includes('"/pwa-icon.svg"'));

  const apiGuard = worker.indexOf('if (url.pathname.startsWith("/api/")) return;');
  const navigationGuard = worker.indexOf('if (request.mode === "navigate")');
  const staticGuard = worker.indexOf('if (!CACHEABLE_STATIC_PATHS.has(url.pathname)) return;');
  const cacheWrite = worker.indexOf('await cache.put(request, response.clone());');
  assert.ok(apiGuard >= 0 && navigationGuard > apiGuard);
  assert.ok(staticGuard > navigationGuard && cacheWrite > staticGuard,
    "only allowlisted static files may be written to cache");
  assert.doesNotThrow(() => new Function(worker), "service worker must be valid JavaScript");
});

test("the main Worker applies the same PWA wrapper to every HTML response", () => {
  const index = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  assert.ok(index.includes('import { withPwaShell } from "./pwa.js";'));
  assert.ok(index.includes("new Response(withPwaShell(html),"));
});

test("offline fallback explains that account and transaction pages require connectivity", () => {
  const offline = readFileSync(new URL("../static/offline.html", import.meta.url), "utf8");
  assert.match(offline, /لا يوجد اتصال بالإنترنت/);
  assert.match(offline, /تحتاج صفحات العملاء والكاشير والإدارة إلى اتصال/);
});
