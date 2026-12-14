import test from "node:test";
import assert from "node:assert/strict";
import { handleManager } from "../src/manager.js";

const deps = { env: {}, sql: async () => [], json: (d, s = 200) => new Response(JSON.stringify(d), { status: s }) };

test("manager APIs reject anonymous, cashier and expired sessions", async () => {
  for (const Cookie of ["", "nafaes_staff_sid=" + "a".repeat(64), "nafaes_mgr_sid=" + "a".repeat(64)]) {
    for (const p of ["session", "overview", "customers", "customers/1"]) {
      const res = await handleManager(new Request("https://x/api/manager/" + p, { headers: { Cookie } }), deps);
      assert.equal(res.status, 401);
    }
  }
});
