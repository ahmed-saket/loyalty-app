import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withPwaShell } from "../src/pwa.js";
import { renderCustomerPage, renderRegistrationPage, renderStaffPage } from "../src/ui.js";

test("one shared PWA shell is attached to the customer, registration, cashier, and manager pages", () => {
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
    assert.ok(enhanced.includes('href="/pwa-icon.svg"'));
    assert.ok(enhanced.includes('navigator.serviceWorker.register("/sw.js"'));
    assert.ok(enhanced.includes('href="/manager"'));
    assert.ok(enhanced.includes('id="pwa-install-button"'));
    assert.ok(enhanced.indexOf('rel="manifest"') < enhanced.indexOf("</head>"));
    assert.ok(enhanced.indexOf("data-pwa-runtime") < enhanced.indexOf("</body>"));

    const runtimeStart = enhanced.indexOf("<script data-pwa-runtime>");
    const runtimeEnd = enhanced.indexOf("</script>", runtimeStart);
    const runtime = enhanced.slice(runtimeStart + "<script data-pwa-runtime>".length, runtimeEnd);
    assert.ok(runtime.length > 0, "PWA runtime script must be present");
    assert.doesNotThrow(() => new Function(runtime), "PWA runtime script must be valid JavaScript");
    assert.equal(withPwaShell(enhanced), enhanced, "PWA shell injection must be idempotent");
  }
});

test("manifest defines one Arabic standalone app with accurate square icons and shortcuts", () => {
  const manifest = JSON.parse(readFileSync(new URL("../static/manifest.webmanifest", import.meta.url), "utf8"));
  assert.equal(manifest.id, "/");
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
  assert.ok(icon192.includes('width="192" height="192"'));
  assert.ok(icon512.includes('width="512" height="512"'));
  assert.ok(icon192.includes("data:image/jpeg;base64,"));
  assert.ok(icon512.includes("data:image/jpeg;base64,"));
});

test("service worker keeps pages and API data network-only and caches only public shell assets", () => {
  const worker = readFileSync(new URL("../static/sw.js", import.meta.url), "utf8");
  const apiGuard = worker.indexOf('if (url.pathname.startsWith("/api/")) return;');
  const navigationGuard = worker.indexOf('if (request.mode === "navigate")');
  const staticGuard = worker.indexOf("if (!CACHEABLE_STATIC_PATHS.has(url.pathname)) return;");
  const cacheWrite = worker.indexOf("await cache.put(request, response.clone());");

  assert.ok(apiGuard >= 0 && navigationGuard > apiGuard);
  assert.ok(staticGuard > navigationGuard && cacheWrite > staticGuard,
    "cache writes must only occur after the public static asset allowlist");
  assert.ok(worker.includes('"/pwa-icon-192.svg"'));
  assert.ok(worker.includes('"/pwa-icon.svg"'));
  assert.ok(worker.includes('caches.match(OFFLINE_URL)'));
  assert.doesNotThrow(() => new Function(worker), "service worker must be valid JavaScript");
});

test("the Worker applies the PWA wrapper through its common HTML response", () => {
  const index = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  assert.ok(index.includes('import { withPwaShell } from "./pwa.js"'));
  assert.ok(index.includes("new Response(withPwaShell(html)"));
});

test("offline fallback explains that customer and transaction pages require connectivity", () => {
  const offline = readFileSync(new URL("../static/offline.html", import.meta.url), "utf8");
  assert.ok(offline.includes("لا يوجد اتصال بالإنترنت"));
  assert.ok(offline.includes("تحتاج صفحات العملاء والكاشير والإدارة إلى اتصال"));
});
