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

  const navAnchors = (markup) =>
    [...markup.matchAll(/<a\b[^>]*href="([^"]*)"/gi)]
      .map((match) => match[1])
      .filter((href) => !href.startsWith("tel:"));
  assert.deepEqual(navAnchors(pages.customerRegistration), []);
  assert.deepEqual(navAnchors(pages.cashier), []);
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
    assert.ok(enhanced.includes('href="/logo.jpg"'));
    assert.equal(enhanced.includes("/pwa-icon"), false, "all app icon metadata must use the shop logo");
    assert.ok(enhanced.includes('navigator.serviceWorker.register("/sw.js"'));
    assert.ok(enhanced.includes('id="pwa-install-button"'));
    assert.ok(enhanced.includes('id="native-update-banner"'));
    assert.ok(enhanced.includes('class="app-contact-footer"'), "every app screen must include the contact footer");
    assert.ok(enhanced.includes('href="tel:0915951442"'), "the contact number must be tap-to-call");
    const footerStart = enhanced.indexOf(".app-contact-footer {");
    const footerEnd = enhanced.indexOf("}", footerStart);
    const footerCss = enhanced.slice(footerStart, footerEnd + 1);
    assert.equal(footerCss.includes("position: fixed"), false,
      "the contact footer must remain in normal document flow, not float above navigation");
    assert.ok(footerCss.includes("margin: 18px auto 20px"),
      "the contact footer must follow the page content with normal spacing");
    assert.ok(enhanced.includes("body { padding-bottom: 112px !important; }"),
      "page content must reserve space for the bottom navigation only");
    assert.ok(enhanced.includes("0915951442"), "the contact number must be visible");
    assert.ok(enhanced.includes("سيتي مول -الدريبي"), "the store address must be visible");
    assert.equal(enhanced.includes('id="pwa-update-banner"'), false);
    assert.ok(enhanced.includes('nativeBridge.downloadAndInstall'));
    assert.ok(enhanced.includes('const INSTALL_STATE_KEY = "nafaes-pwa-installed"'));
    assert.ok(enhanced.includes('window.localStorage.getItem(INSTALL_STATE_KEY) === "1"'));
    assert.ok(enhanced.includes('rememberInstallation();'));
    assert.ok(enhanced.includes('includes("NafaisAlDarNative/")'));
    assert.ok(enhanced.includes('.pwa-install-button[hidden] { display: none !important; }'));
    assert.ok(enhanced.indexOf('rel="manifest"') < enhanced.indexOf("</head>"));
    assert.ok(enhanced.indexOf("data-pwa-runtime") < enhanced.indexOf("</body>"));
    const runtime = enhanced.match(/<script data-pwa-runtime>([\s\S]*?)<\/script>/)?.[1] || "";
    assert.doesNotThrow(() => new Function(runtime), "PWA runtime JavaScript must parse for " + pageName);
    assert.equal(withPwaShell(enhanced,options),enhanced,"PWA shell must remain idempotent");
  }
});


test("installed PWA state is persisted after accepting the install prompt and hides the button in browser tabs", async () => {
  const page = withPwaShell('<!doctype html><html><head></head><body></body></html>');
  const runtime = page.match(/<script data-pwa-runtime>([\s\S]*?)<\/script>/)?.[1] || "";
  const makeHarness = ({ installed = false, userAgent = "Mozilla/5.0", nativeBridge = undefined } = {}) => {
    const listeners = new Map();
    const storage = new Map(installed ? [["nafaes-pwa-installed", "1"]] : []);
    const elements = new Map();
    for (const id of ["pwa-install-button", "native-update-banner", "native-update-version",
      "native-update-notes", "native-update-status", "native-update-button"]) {
      elements.set(id, {
        hidden: id === "pwa-install-button",
        textContent: "",
        disabled: false,
        addEventListener(type, callback) {
          this.listeners ||= new Map();
          this.listeners.set(type, callback);
        }
      });
    }
    const window = {
      AndroidApp: nativeBridge,
      location: { pathname: "/" },
      localStorage: {
        getItem(key) { return storage.get(key) ?? null; },
        setItem(key, value) { storage.set(key, String(value)); }
      },
      matchMedia() { return { matches: false }; },
      addEventListener(type, callback) {
        const values = listeners.get(type) || [];
        values.push(callback);
        listeners.set(type, values);
      },
      alert() {}
    };
    const document = {
      getElementById(id) { return elements.get(id) || null; },
      querySelectorAll() { return []; }
    };
    const navigator = { userAgent, standalone: false };
    const location = { protocol: "https:", hostname: "example.com" };
    let fetchCalls = 0;
    new Function("window", "document", "navigator", "location", "fetch", runtime)(
      window, document, navigator, location, async () => { fetchCalls++; return { ok: false }; }
    );
    return { window, elements, listeners, storage, fetchCalls: () => fetchCalls };
  };

  const alreadyInstalled = makeHarness({ installed: true });
  assert.equal(alreadyInstalled.elements.get("pwa-install-button").hidden, true);

  const nativeApp = makeHarness({
    userAgent: "Android NafaisAlDarNative/2.0",
    nativeBridge: { getInstalledVersionCode: () => 2, downloadAndInstall: () => true }
  });
  assert.equal(nativeApp.elements.get("pwa-install-button").hidden, true);
  assert.equal(nativeApp.fetchCalls(), 1);
  assert.equal(makeHarness().fetchCalls(), 0, "ordinary browser tabs must not check for APK updates");

  const freshInstall = makeHarness();
  const button = freshInstall.elements.get("pwa-install-button");
  assert.equal(button.hidden, false);
  let defaultPrevented = false;
  const beforeInstallPrompt = freshInstall.listeners.get("beforeinstallprompt")?.[0];
  assert.equal(typeof beforeInstallPrompt, "function");
  beforeInstallPrompt({
    preventDefault() { defaultPrevented = true; },
    async prompt() {},
    userChoice: Promise.resolve({ outcome: "accepted" })
  });
  assert.equal(defaultPrevented, true);
  await button.listeners.get("click")();
  assert.equal(freshInstall.storage.get("nafaes-pwa-installed"), "1");
  assert.equal(button.hidden, true);

  const installedEvent = freshInstall.listeners.get("appinstalled")?.[0];
  assert.equal(typeof installedEvent, "function");
  installedEvent();
  assert.equal(button.hidden, true);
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

  for (const manifest of [customerManifest, internalManifest]) {
    assert.deepEqual(manifest.icons, [{ src: "/logo.jpg", type: "image/jpeg", purpose: "any" }]);
    assert.equal(JSON.stringify(manifest).includes("/pwa-icon"), false);
    for (const shortcut of manifest.shortcuts) {
      assert.ok(shortcut.icons.some(icon => icon.src === "/logo.jpg" && icon.type === "image/jpeg"));
    }
  }
});

test("service worker precaches both manifests and only caches approved static assets", () => {
  const worker = readFileSync(new URL("../static/sw.js",import.meta.url),"utf8");
  assert.ok(worker.includes('const CACHE_NAME = "nafaes-pwa-shell-v6";'));
  assert.ok(worker.includes('"/logo.jpg"'));
  assert.equal(worker.includes("/pwa-icon"), false);
  assert.ok(worker.includes('event.data.type === "SKIP_WAITING"'));
  assert.ok(worker.includes('"/customer-manifest.webmanifest"'));
  assert.ok(worker.includes('"/manifest.webmanifest"'));
  assert.ok(worker.includes('if (url.pathname.startsWith("/api/")) return;'));
  assert.ok(worker.includes('if (request.mode === "navigate")'));
  assert.ok(worker.includes('if (!CACHEABLE_STATIC_PATHS.has(url.pathname)) return;'));
  assert.ok(worker.includes('await cache.put(request, response.clone());'));
  assert.doesNotThrow(() => new Function(worker));
});

test("Worker routes public and internal card/registration pages to the correct shell", () => {
  const index = readFileSync(new URL("../src/index.js",import.meta.url),"utf8");
  const customerRoutes = readFileSync(new URL("../src/presentation/http/routes/customer-routes.js",import.meta.url),"utf8");
  const staffRoutes = readFileSync(new URL("../src/presentation/http/routes/staff-routes.js",import.meta.url),"utf8");
  assert.ok(index.includes('handleAppUpdate(request)'));
  assert.ok(index.includes('import { handleAppUpdate } from "./app-update.js"'));
  assert.ok(index.includes("matchCustomerShellRoute"));
  assert.ok(index.includes("dispatchStaffRoutes"));
  assert.ok(customerRoutes.includes('pathname === "/"'));
  assert.ok(customerRoutes.includes('pathname === "/register"'));
  assert.ok(customerRoutes.includes('return htmlResponse(renderCustomerPage({ brandName, currency }), 200, { audience: "customer" });'));
  assert.ok(customerRoutes.includes('return htmlResponse(renderRegistrationPage({ brandName, currency }), 200, { audience: "customer" });'));
  assert.ok(staffRoutes.includes('pathname === "/internal/card"'));
  assert.ok(staffRoutes.includes('pathname === "/internal/register"'));
  assert.ok(staffRoutes.includes('return htmlResponse(renderCustomerPage({ brandName: config.brandName, currency: config.currency }));'));
  assert.ok(staffRoutes.includes('return htmlResponse(renderRegistrationPage({ brandName: config.brandName, currency: config.currency }));'));
  assert.ok(staffRoutes.includes('return htmlResponse(renderStaffPage({ brandName: config.brandName, currency: config.currency }));'));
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
