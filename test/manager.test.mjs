import test from "node:test";
import assert from "node:assert/strict";
import { handleManager } from "../src/manager.js";
import { withPwaShell } from "../src/pwa.js";

const deps = { env: {}, sql: async () => [], json: (d, s = 200) => new Response(JSON.stringify(d), { status: s }) };

test("manager APIs reject anonymous, cashier and expired sessions", async () => {
  for (const Cookie of ["", "nafaes_staff_sid=" + "a".repeat(64), "nafaes_mgr_sid=" + "a".repeat(64)]) {
    for (const p of ["session", "overview", "customers", "customers/1"]) {
      const res = await handleManager(new Request("https://x/api/manager/" + p, { headers: { Cookie } }), deps);
      assert.equal(res.status, 401);
    }
  }
});


test("manager dashboard uses the shared shop logo asset", async () => {
  const res = await handleManager(
    new Request("https://x/manager"),
    { ...deps, html: (value) => new Response(withPwaShell(value), { headers: { "Content-Type": "text/html; charset=utf-8" } }) }
  );
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes('<img src="/logo.jpg"'));
  assert.ok(html.includes('<link rel="manifest" href="/manifest.webmanifest">'));
  assert.ok(html.includes('<script data-pwa-runtime>'));
  assert.ok(html.includes('aria-label="التنقل بين أقسام التطبيق"'));

  const scriptStart = html.indexOf("<script>");
  const scriptEnd = html.indexOf("</script>", scriptStart);
  assert.ok(scriptStart >= 0 && scriptEnd > scriptStart, "manager script must be present");
  const managerScript = html.slice(scriptStart + "<script>".length, scriptEnd);
  assert.doesNotThrow(() => new Function(managerScript), "manager dashboard script must be valid JavaScript");
  assert.ok(managerScript.includes("async function api(path, options = {})"));
  assert.ok(managerScript.includes('credentials: "same-origin"'));
  assert.ok(managerScript.includes('headers.set("Accept", "application/json")'));
  assert.ok(managerScript.includes("responseText = await response.text()"));
});
