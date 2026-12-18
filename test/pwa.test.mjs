import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withPwaShell } from "../src/pwa.js";
import { renderCustomerPage, renderRegistrationPage, renderStaffPage } from "../src/ui.js";

test("customer pages use customer-only navigation; internal pages retain all four sections", () => {
  const pages = {
    customerCard: renderCustomerPage({ brandName: "نفائس الدار", currency: "د.ل" }),
    customerRegistration: renderRegistrationPage({ brandName: "نفائس الدار", currency: "د.ل" }),
    internalCard: renderCustomerPage({ brandName: "نفائس الدار", currency: "د.ل" }),
    internalRegistration: renderRegistrationPage({ brandName: "نفائس الدار", currency: "د.ل" }),
    cashier: renderStaffPage({ brandName: "نفائس الدار", currency: "د.ل" }),
    manager: '<!doctype html><html><head><title>Manager</title></head><body><main>Manager</main></body></html>'
  };

  const customerPages = [
    withPwaShell(pages.customerCard, { audience: "customer" }),
    withPwaShell(pages.customerRegistration, { audience: "customer" })
  ];
  for (const renderedPage of customerPages) {
    assert.ok(renderedPage.includes('<script src="/engagement.js"></script>'),
      "customer registration and card pages must load the engagement controller before interaction");
    assert.equal(renderedPage.split('href="/"').length - 1, 1);
    assert.equal(renderedPage.split('href="/register"').length - 1, 1);
    assert.equal(renderedPage.includes('href="/internal/card"'), false);
    assert.equal(renderedPage.includes('href="/internal/register"'), false);
    assert.equal(renderedPage.includes('href="/staff"'), false);
    assert.equal(renderedPage.includes('href="/manager"'), false);
    assert.ok(renderedPage.includes('rel="manifest" href="/customer-manifest.webmanifest"'));
    assert.ok(renderedPage.includes("grid-template-columns: repeat(2, minmax(0, 1fr))"));
  }

  const internalPages = [
    ["internal card", pages.internalCard],
    ["internal registration", pages.internalRegistration],
    ["cashier", pages.cashier],
    ["manager", pages.manager]
  ];
  for (const [pageName,page] of internalPages) {
    const renderedPage = withPwaShell(page);
    assert.equal(renderedPage.includes("/engagement.js"), false,
      pageName + " must not load the customer permission controller");
    for (const route of ["/internal/card", "/internal/register", "/staff", "/manager"]) {
      assert.equal(renderedPage.split('href="' + route + '"').length - 1, 1,
        pageName + " must retain internal navigation to " + route);
    }
    assert.ok(renderedPage.includes('rel="manifest" href="/manifest.webmanifest"'));
    assert.ok(renderedPage.includes('aria-label="التنقل بين أقسام التطبيق"'));
    assert.ok(renderedPage.includes("grid-template-columns: repeat(4, minmax(0, 1fr))"));
    assert.equal(renderedPage.includes('href="/register"'), false,
      pageName + " must not route internal users into the customer-only registration shell");
  }

  assert.equal(pages.customerRegistration.includes("<a "), false);
  assert.equal(pages.cashier.includes("<a "), false);
  assert.ok(pages.cashier.includes('id="session-timer-label"'));
  assert.ok(pages.cashier.includes('aria-live="polite"'));

  for (const [pageName,page,options] of [
    ["customer card",pages.customerCard,{audience:"customer"}],
    ["customer registration",pages.customerRegistration,{audience:"customer"}],
    ["internal card",pages.internalCard,{}],
    ["internal registration",pages.internalRegistration,{}],
    ["cashier",pages.cashier,{}],
    ["manager",pages.manager,{}]
  ]) {
    const enhanced = withPwaShell(page,options);
    assert.ok(enhanced.includes('name="theme-color" content="#251a12"'));
    assert.ok(enhanced.includes('href="/pwa-icon.svg"'));
    assert.ok(enhanced.includes('navigator.serviceWorker.register("/sw.js"'));
    assert.ok(enhanced.includes('id="pwa-install-button"'));
    assert.ok(enhanced.indexOf('rel="manifest"') < enhanced.indexOf("</head>"));
    assert.ok(enhanced.indexOf("data-pwa-runtime") < enhanced.indexOf("</body>"));
    const runtime = enhanced.match(/<script data-pwa-runtime>([\s\S]*?)<\/script>/)?.[1] || "";
    assert.doesNotThrow(() => new Function(runtime), "PWA runtime JavaScript must parse for " + pageName);
    assert.equal(withPwaShell(enhanced,options),enhanced,"PWA shell must remain idempotent");
  }
});

test("the customer manifest exposes only card and registration, while the internal PWA starts inside its own route space", () => {
  const customerManifest = JSON.parse(readFileSync(new URL("../static/customer-manifest.webmanifest", import.meta.url), "utf8"));
  const internalManifest = JSON.parse(readFileSync(new URL("../static/manifest.webmanifest", import.meta.url), "utf8"));

  assert.equal(customerManifest.start_url, "/");
  assert.equal(customerManifest.scope, "/");
  assert.deepEqual(customerManifest.shortcuts.map(x=>x.url), ["/register"]);
  assert.equal(JSON.stringify(customerManifest).includes("/staff"),false);
  assert.equal(JSON.stringify(customerManifest).includes("/manager"),false);

  assert.equal(internalManifest.id,"/");
  assert.equal(internalManifest.start_url,"/internal/card");
  assert.equal(internalManifest.scope,"/");
  assert.deepEqual(internalManifest.shortcuts.map(x=>x.url), ["/internal/register","/staff","/manager"]);

  for (const manifest of [customerManifest,internalManifest]) {
    assert.ok(manifest.icons.some(x=>x.src==="/pwa-icon-192.svg" && x.sizes==="192x192"));
    assert.ok(manifest.icons.some(x=>x.src==="/pwa-icon.svg" && x.sizes==="512x512"));
  }
});

test("service worker precaches both manifests and only caches approved static assets", () => {
  const worker = readFileSync(new URL("../static/sw.js",import.meta.url),"utf8");
  assert.ok(worker.includes('const CACHE_NAME = "nafaes-pwa-shell-v4";'));
  assert.ok(worker.includes('"/customer-manifest.webmanifest"'));
  assert.ok(worker.includes('"/engagement.js"'));
  assert.ok(worker.includes('"/manifest.webmanifest"'));
  assert.ok(worker.includes('if (url.pathname.startsWith("/api/")) return;'));
  assert.ok(worker.includes('if (request.mode === "navigate")'));
  assert.ok(worker.includes('if (!CACHEABLE_STATIC_PATHS.has(url.pathname)) return;'));
  assert.ok(worker.includes('await cache.put(request, response.clone());'));
  assert.ok(worker.includes('self.addEventListener("push"'));
  assert.ok(worker.includes('self.addEventListener("notificationclick"'));
  assert.ok(worker.includes("safeNotificationTarget"));
  assert.doesNotThrow(() => new Function(worker));
});

test("Worker routes public and internal card/registration pages to the correct shell", () => {
  const index = readFileSync(new URL("../src/index.js",import.meta.url),"utf8");
  assert.ok(index.includes('pathname === "/"'));
  assert.ok(index.includes('pathname === "/register"'));
  assert.ok(index.includes('pathname === "/internal/card"'));
  assert.ok(index.includes('pathname === "/internal/register"'));
  assert.ok(index.includes('return htmlResponse(renderCustomerPage({ brandName, currency }), 200, { audience: "customer" });'));
  assert.ok(index.includes('return htmlResponse(renderRegistrationPage({ brandName, currency }), 200, { audience: "customer" });'));
  assert.ok(index.includes('return htmlResponse(renderCustomerPage({ brandName, currency }));'));
  assert.ok(index.includes('return htmlResponse(renderRegistrationPage({ brandName, currency }));'));
  assert.ok(index.includes('return htmlResponse(renderStaffPage({ brandName, currency }));'));
});

test("manager quick action opens the internal registration route", () => {
  const managerPage = readFileSync(new URL("../src/manager-page.js",import.meta.url),"utf8");
  assert.ok(managerPage.includes('window.location.href = "/internal/register";'));
  assert.equal(managerPage.includes('window.location.href = "/register";'),false);
});

test("offline fallback explains that account and transaction pages require connectivity", () => {
  const offline = readFileSync(new URL("../static/offline.html",import.meta.url),"utf8");
  assert.match(offline,/لا يوجد اتصال بالإنترنت/);
  assert.match(offline,/تحتاج صفحات العملاء والكاشير والإدارة إلى اتصال/);
});
