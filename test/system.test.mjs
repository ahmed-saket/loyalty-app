import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

import {
  qrEncoderScriptBlock,
  renderCustomerPage,
  renderRegistrationPage,
  renderStaffPage,
} from "../src/ui.js";
import {
  generateQrToken,
  identifyCustomer,
  normalizePhone,
  phoneCandidates,
  serializeCustomer,
} from "../src/qr.js";
import {
  applyEarnTransaction,
  applyRedeemTransaction,
  applyRefundReversal,
} from "../src/loyalty.js";
import {
  buildClearSessionCookie,
  buildSessionCookie,
  createStaffSession,
  hashPin,
  verifyAdminSecret,
  verifyPinHash,
} from "../src/auth.js";

// Independent ISO/IEC 18004 decoder for Versions 1..5 EC-L to verify generated QR matrices
function decodeQrMatrix(grid) {
  const N = grid.length;
  const version = (N - 17) / 4;
  assert.ok([1, 2, 3, 4, 5].includes(version), `Unexpected QR size ${N}`);

  const VERSIONS = {
    1: { dataCw: 19, ecCw: 7, align: [] },
    2: { dataCw: 34, ecCw: 10, align: [6, 18] },
    3: { dataCw: 55, ecCw: 15, align: [6, 22] },
    4: { dataCw: 80, ecCw: 20, align: [6, 26] },
    5: { dataCw: 108, ecCw: 26, align: [6, 30] },
  };
  const spec = VERSIONS[version];

  // Check dark module
  assert.equal(grid[4 * version + 9][8], true, "Dark module must be set");

  // Decode format bits from both areas and verify exact match + BCH check
  const tlCoords = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  let fmt1 = 0;
  for (const [r, c] of tlCoords) fmt1 = (fmt1 << 1) | (grid[r][c] ? 1 : 0);

  let fmt2 = 0;
  for (let i = 0; i < 7; i++) fmt2 = (fmt2 << 1) | (grid[N - 1 - i][8] ? 1 : 0);
  for (let i = 7; i < 15; i++) fmt2 = (fmt2 << 1) | (grid[8][N - 15 + i] ? 1 : 0);

  assert.equal(fmt1, fmt2, "Format info copies must match");
  const unmaskedFmt = fmt1 ^ 0x5412;
  // Verify BCH(15,5) remainder is 0
  let rem = unmaskedFmt;
  const poly = 0x537;
  for (let bit = 14; bit >= 10; bit--) {
    if ((rem >>> bit) & 1) rem ^= poly << (bit - 10);
  }
  assert.equal(rem, 0, "Format info BCH remainder must be 0");

  const fmtData = unmaskedFmt >>> 10;
  const ecLevel = (fmtData >>> 3) & 0x3;
  const mask = fmtData & 0x7;
  assert.equal(ecLevel, 1, "Expected EC level L (01)");

  // Build reservation map identically to ISO spec
  const reserved = Array.from({ length: N }, () => Array(N).fill(false));
  const markFinder = (r0, c0) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = r0 + r, cc = c0 + c;
        if (rr >= 0 && rr < N && cc >= 0 && cc < N) reserved[rr][cc] = true;
      }
    }
  };
  markFinder(0, 0);
  markFinder(0, N - 7);
  markFinder(N - 7, 0);

  for (const cr of spec.align) {
    for (const cc of spec.align) {
      if (reserved[cr][cc]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) reserved[cr + dr][cc + dc] = true;
      }
    }
  }
  for (let i = 8; i < N - 8; i++) {
    reserved[6][i] = true;
    reserved[i][6] = true;
  }
  reserved[4 * version + 9][8] = true;
  for (let i = 0; i < 9; i++) {
    reserved[8][i] = true;
    reserved[i][8] = true;
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][N - 1 - i] = true;
    reserved[N - 1 - i][8] = true;
  }

  const maskPred = (m, r, c) => {
    switch (m) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    }
  };

  // Extract raw bits in zig-zag order
  const rawBits = [];
  let upward = true;
  for (let col = N - 1; col >= 1; col -= 2) {
    if (col === 6) col = 5;
    for (let step = 0; step < N; step++) {
      const row = upward ? (N - 1 - step) : step;
      for (let d = 0; d < 2; d++) {
        const c = col - d;
        if (!reserved[row][c]) {
          const bit = grid[row][c] ^ maskPred(mask, row, c);
          rawBits.push(bit ? 1 : 0);
        }
      }
    }
    upward = !upward;
  }

  const totalCw = spec.dataCw + spec.ecCw;
  const codewords = [];
  for (let i = 0; i < totalCw; i++) {
    let cw = 0;
    for (let b = 0; b < 8; b++) cw = (cw << 1) | rawBits[i * 8 + b];
    codewords.push(cw);
  }

  // Verify Reed-Solomon syndromes S_0 .. S_{ecCw-1} are all 0 over GF(256)
  const exp = new Array(256);
  const log = new Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    exp[i] = x;
    log[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  exp[255] = exp[0];
  const gfMul = (a, b) => (a === 0 || b === 0 ? 0 : exp[(log[a] + log[b]) % 255]);

  for (let root = 0; root < spec.ecCw; root++) {
    let acc = 0;
    const alpha = exp[root];
    for (const cw of codewords) {
      acc = gfMul(acc, alpha) ^ cw;
    }
    assert.equal(acc, 0, `RS syndrome ${root} must be 0`);
  }

  // Decode Byte mode payload
  const dataBits = [];
  for (let i = 0; i < spec.dataCw; i++) {
    for (let b = 7; b >= 0; b--) dataBits.push((codewords[i] >>> b) & 1);
  }
  const readBits = (offset, len) => {
    let v = 0;
    for (let i = 0; i < len; i++) v = (v << 1) | dataBits[offset + i];
    return v;
  };
  const mode = readBits(0, 4);
  assert.equal(mode, 4, "Mode must be Byte (0100)");
  const byteLen = readBits(4, 8);
  const outBytes = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) outBytes[i] = readBits(12 + i * 8, 8);
  return new TextDecoder().decode(outBytes);
}

test("QR encoder produces valid, non-truncated, RS-verified QR matrices for tokens and UTF-8", () => {
  const ctx = { TextEncoder };
  vm.runInNewContext(qrEncoderScriptBlock(), ctx);

  const samples = [
    "hello",
    "ND-000001",
    "نفائس الدار",
    "a".repeat(32),
    "b".repeat(70),
    "c".repeat(100),
  ];
  for (let i = 0; i < 15; i++) {
    samples.push(generateQrToken());
  }

  for (const s of samples) {
    const { grid, size } = ctx.generateRealQrMatrix(s);
    assert.equal(grid.length, size);
    const decoded = decodeQrMatrix(grid);
    assert.equal(decoded, s);

    const svg = ctx.buildQrSvg(s, 180);
    assert.ok(svg.startsWith("<svg "));
    assert.ok(svg.includes(`width="180"`));
  }
});

test("UI HTML pages escape brandName/currency, have valid JS syntax, and avoid XSS/undefined bugs", () => {
  const brandName = `<img src=x onerror="alert(1)">`;
  const currency = `"'><script>`;

  for (const renderFn of [renderCustomerPage, renderRegistrationPage, renderStaffPage]) {
    const html = renderFn({ brandName, currency });
    assert.ok(html.includes('<img class="brand-logo-image" src="/logo.jpg" alt="" width="54" height="54" decoding="async" />'));
    assert.ok(html.includes('<link rel="icon" type="image/jpeg" href="/logo.jpg" />'));
    assert.ok(!html.includes(`<img src=x onerror="alert(1)">`));
    assert.ok(!html.includes(`"'><script>`));

    const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(scriptMatch, "Page must contain script tag");
    assert.doesNotThrow(() => new vm.Script(scriptMatch[1]), "Embedded browser JS must parse cleanly");
  }

  const custHtml = renderCustomerPage({ brandName: "نفائس الدار", currency: "د.ل" });
  assert.ok(!custHtml.includes("t.note || t.tx_type) + '</span>'"));

  const regHtml = renderRegistrationPage({ brandName: "نفائس الدار", currency: "د.ل" });
  assert.ok(!regHtml.includes(`localStorage.setItem("nafaes_phone", c.phone)`));

  const staffHtml = renderStaffPage({ brandName: "نفائس الدار", currency: "د.ل" });
  assert.ok(!staffHtml.includes("data.customer.full_name + ' ('"));
  assert.ok(staffHtml.includes(`id="s-refund-tx-id"`));
  assert.ok(staffHtml.includes(`id="btn-pair-device"`));
  assert.ok(!staffHtml.includes(`id="admin-disable-pin"`));
  assert.ok(custHtml.includes(`id="show-device-code"`));
});

test("Phone normalization and candidate matching unify Libyan formats and Arabic digits", () => {
  assert.equal(normalizePhone("091-123-4567"), "0911234567");
  assert.equal(normalizePhone("+218 91 123 4567"), "0911234567");
  assert.equal(normalizePhone("00218911234567"), "0911234567");
  assert.equal(normalizePhone("911234567"), "0911234567");
  assert.equal(normalizePhone("٠٩١١٢٣٤٥٦٧"), "0911234567");

  const cands = phoneCandidates("0911234567");
  assert.ok(cands.includes("0911234567"));
  assert.ok(cands.includes("+218911234567"));
  assert.ok(cands.includes("218911234567"));
});

test("identifyCustomer rejects revoked QR even via query and flags ambiguous names", async () => {
  const mockSql = async (strings, ...values) => {
    const text = strings.join("?");
    if (text.includes("WHERE qr_token =")) {
      if (values[0] === "nfq_revoked") {
        return [{ id: 1, full_name: "أحمد", qr_token: "nfq_revoked", qr_status: "REVOKED" }];
      }
      return [];
    }
    if (text.includes("LOWER(full_name) LIKE")) {
      if (values[0] === "%محمد%") {
        return [
          { id: 10, full_name: "محمد علي" },
          { id: 9, full_name: "محمد صالح" },
        ];
      }
      if (values[0] === "%سالم%") {
        return [{ id: 5, full_name: "سالم عمر", points: 10, qr_token: "nfq_abc" }];
      }
      return [];
    }
    return [];
  };

  const revoked = await identifyCustomer(mockSql, { query: "nfq_revoked" });
  assert.equal(revoked.ok, false);
  assert.equal(revoked.status, 403);
  assert.equal(revoked.qr_status, "REVOKED");

  const ambiguous = await identifyCustomer(mockSql, { query: "محمد" });
  assert.equal(ambiguous.ok, false);
  assert.equal(ambiguous.status, 409);

  const unique = await identifyCustomer(mockSql, { query: "سالم" });
  assert.equal(unique.ok, true);
  assert.equal(unique.customer.id, 5);
});

test("Loyalty transactions validate inputs, run inside txRunner, and guard against double refunds", async () => {
  const calls = [];
  const state = {
    customer: { id: 1, full_name: "ليلى", points: 100, total_spent_lyd: 100, tier: "برونزي" },
    txs: [{ id: 7, customer_id: 1, tx_type: "EARN", amount_lyd: 50, points_delta: 50 }],
    reversals: new Set(),
  };

  const txRunner = async (fn) => {
    calls.push("BEGIN");
    const query = async (text, params) => {
      if (text.includes("FROM customers") && text.includes("FOR UPDATE")) {
        calls.push("FOR_UPDATE");
        return { rows: [{ ...state.customer }] };
      }
      if (text.includes("UPDATE customers")) {
        state.customer.points = params[0];
        if (text.includes("total_spent_lyd")) {
          state.customer.total_spent_lyd = params[1];
          state.customer.tier = params[2];
        } else {
          state.customer.tier = params[1];
        }
        return { rows: [{ ...state.customer }] };
      }
      if (text.includes("INSERT INTO transactions")) {
        const tx = {
          id: 8,
          tx_type: text.includes("'EARN'") ? "EARN" : text.includes("'REDEEM'") ? "REDEEM" : "REFUND",
          amount_lyd: params[1],
          points_delta: params[2],
          note: params[3],
        };
        if (tx.tx_type === "REFUND") state.reversals.add(params[4]);
        return { rows: [tx] };
      }
      if (text.includes("FROM transactions") && text.includes("WHERE id = $1 AND customer_id = $2")) {
        return { rows: state.txs.filter((tx) => tx.id === params[0] && tx.customer_id === params[1]) };
      }
      if (text.includes("FROM transactions") && text.includes("tx_type IN ('EARN', 'REDEEM')")) {
        return { rows: state.txs };
      }
      if (text.includes("WHERE reference_tx_id")) {
        return { rows: state.reversals.has(params[0]) ? [{ id: 99 }] : [] };
      }
      return { rows: [] };
    };
    const res = await fn(query);
    calls.push("COMMIT");
    return res;
  };

  await assert.rejects(
    () => applyEarnTransaction(txRunner, { customerId: 1, amountLyd: "abc", pointsPerLyd: 1 }),
    (err) => err.status === 400
  );
  await assert.rejects(
    () => applyRedeemTransaction(txRunner, { customerId: 1, pointsToRedeem: "10abc", lydPerPoint: 0.1 }),
    (err) => err.status === 400
  );

  const earnRes = await applyEarnTransaction(txRunner, {
    customerId: 1,
    amountLyd: 200,
    pointsPerLyd: 1,
    multiplier: 1,
    note: "شراء",
    operationId: "11111111-1111-4111-8111-111111111111",
  });
  assert.equal(earnRes.customer.points, 300);
  assert.equal(earnRes.customer.tier, "فضي");
  assert.equal(calls[0], "BEGIN");
  assert.equal(calls[1], "FOR_UPDATE");
  assert.equal(calls[2], "COMMIT");

  const refund1 = await applyRefundReversal(txRunner, { customerId: 1, transactionId: 7, note: "مرتجع" });
  assert.equal(refund1.reversedPoints, -50);
  assert.equal(refund1.customer.points, 250);

  await assert.rejects(
    () => applyRefundReversal(txRunner, { customerId: 1, transactionId: 7, note: "مرتجع مكرر" }),
    (err) => err.status === 409
  );
});

test("refund operations reject missing transaction IDs before opening a database transaction", async () => {
  let transactionStarted = false;
  await assert.rejects(
    () => applyRefundReversal(async (fn) => {
      transactionStarted = true;
      return fn(async () => ({ rows: [] }));
    }, { customerId: 1 }),
    (err) => err.status === 400
  );
  assert.equal(transactionStarted, false);
});

test("Auth helpers handle PIN hashing, conditional Secure cookies, and admin secret verification", async () => {
  const { saltHex, hashHex } = await hashPin("4829");
  assert.equal(await verifyPinHash("4829", saltHex, hashHex), true);
  assert.equal(await verifyPinHash("0000", saltHex, hashHex), false);

  const httpsCookie = buildSessionCookie("tok", 900, { secure: true });
  const httpCookie = buildSessionCookie("tok", 900, { secure: false });
  assert.ok(httpsCookie.includes("Secure;"));
  assert.ok(!httpCookie.includes("Secure;"));
  assert.ok(!buildClearSessionCookie({ secure: false }).includes("Secure;"));

  const env = { ADMIN_SECRET: "super-secret-value" };
  const okReq = new Request("https://example.com/api/admin/pin", {
    headers: { "X-Admin-Secret": "super-secret-value" },
  });
  const badLenReq = new Request("https://example.com/api/admin/pin", {
    headers: { "X-Admin-Secret": "short" },
  });
  assert.equal((await verifyAdminSecret(okReq, {}, env)).ok, true);
  assert.equal((await verifyAdminSecret(badLenReq, {}, env)).ok, false);

  const queries = [];
  const mockSql = async (strings) => {
    queries.push(strings.join("?"));
    return [];
  };
  await createStaffSession(mockSql, 900);
  assert.ok(queries[0].includes("DELETE FROM staff_sessions WHERE expires_at <= NOW()"));
  assert.ok(queries[1].includes("INSERT INTO staff_sessions"));

  const custJson = serializeCustomer({ id: 1, full_name: "علي", phone: "0911111111", points: 10 }, { scope: "customer" });
  assert.equal(custJson.phone, undefined);
});
