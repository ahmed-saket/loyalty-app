import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withPwaShell } from "../src/pwa.js";
import { renderCustomerPage, renderRegistrationPage, renderStaffPage } from "../src/ui.js";

test("customer pages use a customer-only PWA shell while staff and manager keep the internal shell", () => {
  const pages = {
    customer: renderCustomerPage({ brandName: "نفائس الدار", currency: "د.ل" }),
    registration: renderRegistrationPage({ brandName: "نفائس الدار", currency: "د.ل" }),
    cashier: renderStaffPage({ brandName: "نفائس الدار", currency: "د.ل" }),
    manager: '<!doctype html><html><head><title>Manager</title></head><body><main>Manager</main></body></html>'
  };

  const customerPage = withPwaShell(pages.customer, { audience: "customer" });
  const registrationPage = withPwaShell(pages.registration, { audience: "customer" });

  for (const [pageName, renderedPage] of [
    ["customer", customerPage],
    ["registration", registrationPage]
  ]) {
    assert.equal(renderedPage.split('href="/"').length - 1, 1,
      pageName + " page should contain the customer-card navigation item exactly once");
    assert.equal(renderedPage.split('href="/register"').length - 1, 1,
      pageName + " page should contain the registration navigation item exactly once");
    assert.equal(renderedPage.includes('href="/staff"'), false,
      pageName + " page must not expose cashier navigation");
    assert.equal(renderedPage.includes('href="/manager"'), false,
      pageName + " page must not expose manager navigation");
    assert.ok(renderedPage.includes('rel="manifest" href="/customer-manifest.webmanifest"'));
    assert.ok(renderedPage.includes('aria-label="التنقل بين بطاقة العميل والتسجيل"'));
    assert.ok(renderedPage.includes("grid-template-columns: repeat(2, minmax(0, 1fr))"));
  }

  const cashierPage = withPwaShell(pages.cashier);
  const managerPage = withPwaShell(pages.manager);
  for (const [pageName, renderedPage] of [
    ["cashier", cashierPage],
    ["manager", managerPage]
  ]) {
    for (const route of ["/", "/register", "/staff", "/manager"]) {
      assert.equal(renderedPage.split('href="' + route + '"').length - 1, 1,
        pageName + " page should retain the existing " + route + " navigation item");
    }
    assert.ok(renderedPage.includes('rel="manifest" href="/manifest.webmanifest"'));
    assert.ok(renderedPage.includes('aria-label="التنقل بين أقسام التطبيق"'));
    assert.ok(renderedPage.includes("grid-template-columns: repeat(4, minmax(0, 1fr))"));
  }

  assert.equal(pages.registration.includes("<a "), false,
    "registration page must not create its own in-page navigation anchors");
  assert.equal(pages.cashier.includes("<a "), false,
    "cashier page must not create its own in-page navigation anchors");
  assert.ok(pages.cashier.includes('id="session-timer-label"'),
    "cashier session timer must remain available");
  assert.ok(pages.cashier.includes('aria-live="polite"'),
    "cashier session timer should announce status accessibly");

  for (const [pageName, page, options] of [
    ["customer", pages.customer, { audience: "customer" }],
    ["registration", pages.registration, { audience: "customer" }],
    ["cashier", pages.cashier, {}],
    ["manager", pages.manager, {}]
  ]) {
    const enhanced = withPwaShell(page, options);
    assert.ok(enhanced.includes('name="theme-color" content="#251a12"'));
    assert.ok(enhanced.includes('href="/pwa-icon.svg"'));
    assert.ok(enhanced.includes('navigator.serviceWorker.register("/sw.js"'));
    assert.ok(enhanced.includes('id="pwa-install-button"'));
    assert.ok(enhanced.indexOf('rel="manifest"') < enhanced.indexOf("</head>"));
    assert.ok(enhanced.indexOf("data-pwa-runtime") < enhanced.indexOf("</body>"));

    const runtime = enhanced.match(/<script data-pwa-runtime>([\s\S]*?)<\/script>/)?.[1] || "";
    assert.ok(runtime.length > 0, "PWA runtime script must be present on " + pageName);
    assert.doesNotThrow(() => new Function(runtime), "PWA runtime script must be valid JavaScript");
    assert.equal(withPwaShell(enhanced, options), enhanced, "PWA shell injection must be idempotent");
  }
});

test("customer manifest contains only customer-facing launch options", () => {
  const customerManifest = JSON.parse(readFileSync(new URL("../static/customer-manifest.webmanifest", import.meta.url), "utf8"));
  const internalManifest = JSON.parse(readFileSync(new URL("../static/manifest.webmanifest", import.meta.url), "utf8"));

  assert.equal(customerManifest.start_url, "/");
  assert.equal(customerManifest.scope, "/");
  assert.equal(customerManifest.display, "standalone");
  assert.equal(customerManifest.lang, "ar");
  assert.equal(customerManifest.dir, "rtl");
  assert.notEqual(customerManifest.id, internalManifest.id);
  assert.deepEqual(customerManifest.shortcuts.map((shortcut) => shortcut.url), ["/register"]);
  assert.equal(JSON.stringify(customerManifest).includes("/staff"), false);
  assert.equal(JSON.stringify(customerManifest).includes("/manager"), false);

  assert.equal(internalManifest.start_url, "/");
  assert.equal(internalManifest.scope, "/");
  assert.deepEqual(internalManifest.shortcuts.map((shortcut) => shortcut.url), ["/register", "/staff", "/manager"]);

  for (const manifest of [customerManifest, internalManifest]) {
    assert.ok(manifest.icons.some((icon) => icon.src === "/pwa-icon-192.svg" && icon.sizes === "192x192"));
    assert.ok(manifest.icons.some((icon) => icon.src === "/pwa-icon.svg" && icon.sizes === "512x512"));
  }

  const icon192 = readFileSync(new URL("../static/pwa-icon-192.svg", import.meta.url), "utf8");
  const icon512 = readFileSync(new URL("../static/pwa-icon.svg", import.meta.url), "utf8");
  assert.match(icon192, /<svg[^>]+width="192"[^>]+height="192"/);
  assert.match(icon512, /<svg[^>]+width="512"[^>]+height="512"/);
  assert.ok(icon512.includes("data:image/jpeg;base64,"));
});

test("service worker keeps dynamic pages network-only and precaches both manifests", () => {
  const worker = readFileSync(new URL("../static/sw.js", import.meta.url), "utf8");
  assert.ok(worker.includes('if (url.pathname.startsWith("/api/")) return;'));
  assert.ok(worker.includes('if (request.mode === "navigate")'));
  assert.ok(worker.includes("fetch(request).catch"));
  assert.ok(worker.includes('"/pwa-icon-192.svg"'));
  assert.ok(worker.includes('"/pwa-icon.svg"'));
  assert.ok(worker.includes('"/customer-manifest.webmanifest"'));

  const apiGuard = worker.indexOf('if (url.pathname.startsWith("/api/")) return;');
  const navigationGuard = worker.indexOf('if (request.mode === "navigate")');
  const staticGuard = worker.indexOf("if (!CACHEABLE_STATIC_PATHS.has(url.pathname)) return;");
  const cacheWrite = worker.indexOf("await cache.put(request, response.clone());");
  assert.ok(apiGuard >= 0 && navigationGuard > apiGuard);
  assert.ok(staticGuard > navigationGuard && cacheWrite > staticGuard,
    "only allowlisted static files may be written to cache");
  assert.doesNotThrow(() => new Function(worker), "service worker must be valid JavaScript");
});

test("Worker routes customer pages through the customer shell and keeps internal pages on the existing shell", () => {
  const index = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  assert.ok(index.includes('import { withPwaShell } from "./pwa.js";'));
  assert.ok(index.includes("new Response(withPwaShell(html, { audience }),"));
  assert.ok(index.includes('return htmlResponse(renderCustomerPage({ brandName, currency }), 200, { audience: "customer" });'));
  assert.ok(index.includes('return htmlResponse(renderRegistrationPage({ brandName, currency }), 200, { audience: "customer" });'));
  assert.ok(index.includes('return htmlResponse(renderStaffPage({ brandName, currency }));'));
  assert.ok(index.includes('html: htmlResponse,'));
});

test("offline fallback explains that account and transaction pages require connectivity", () => {
  const offline = readFileSync(new URL("../static/offline.html", import.meta.url), "utf8");
  assert.match(offline, /لا يوجد اتصال بالإنترنت/);
  assert.match(offline, /تحتاج صفحات العملاء والكاشير والإدارة إلى اتصال/);
});
