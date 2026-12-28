import test from "node:test";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

import {
  applyEarnTransaction,
  applyRedeemTransaction,
  applyRefundReversal,
  calculateEarnedPoints,
  isJanuary2027RegistrationBonusEligible,
  JANUARY_2027_REGISTRATION_BONUS_POINTS,
  roundMoney,
} from "../src/loyalty.js";
import { ensureCustomerQr, identifyCustomer } from "../src/qr.js";
import { renderCustomerPage, renderRegistrationPage, renderStaffPage } from "../src/ui.js";

const operationId = "22222222-2222-4222-8222-222222222222";

test("January 2027 registration bonus has inclusive January dates only", () => {
  assert.equal(JANUARY_2027_REGISTRATION_BONUS_POINTS, 25);
  assert.equal(isJanuary2027RegistrationBonusEligible("2027-01-01"), true);
  assert.equal(isJanuary2027RegistrationBonusEligible("2027-01-31"), true);
  assert.equal(isJanuary2027RegistrationBonusEligible("2026-12-31"), false);
  assert.equal(isJanuary2027RegistrationBonusEligible("2027-02-01"), false);
  assert.equal(isJanuary2027RegistrationBonusEligible("2027-01-00"), false);
});

test("decimal-safe money and points calculations preserve two-decimal values", () => {
  assert.equal(roundMoney("10.105"), 10.11);
  assert.equal(roundMoney("0.1").toFixed(2), "0.10");
  assert.equal(roundMoney("0.2").toFixed(2), "0.20");
  assert.equal(calculateEarnedPoints("4.99", "1", 1), 0);
  assert.equal(calculateEarnedPoints("5.00", "1", 1), 1);
  assert.equal(calculateEarnedPoints("9.99", "1", 1), 1);
  assert.equal(calculateEarnedPoints("10.00", "1", 1), 2);
  assert.equal(calculateEarnedPoints("10.10", "1", 2), 4);
  assert.equal(calculateEarnedPoints("14.99", "1", 2), 4);
});

test("EARN uses operation ID as an idempotent key and rejects changed payloads", async () => {
  const state = {
    customer: { id: 1, points: 0, total_spent_lyd: "0.00", tier: "برونزي" },
    transactions: [],
    nextId: 1,
  };
  const txRunner = async (fn) => {
    const working = structuredClone(state);
    const query = async (sql, params) => {
      if (sql.includes("FROM customers") && sql.includes("FOR UPDATE")) {
        return { rows: [{ ...working.customer }] };
      }
      if (sql.includes("FROM transactions WHERE operation_id")) {
        return { rows: working.transactions.filter((tx) => tx.operation_id === params[0]) };
      }
      if (sql.includes("FROM vouchers") && sql.includes("issue_operation_id")) {
        return { rows: working.vouchers.filter((voucher) => voucher.issue_operation_id === params[0]) };
      }
      if (sql.includes("UPDATE customers")) {
        working.customer = {
          ...working.customer,
          points: params[0],
          total_spent_lyd: params[1],
          tier: params[2],
        };
        return { rows: [{ ...working.customer }] };
      }
      if (sql.includes("INSERT INTO transactions")) {
        const tx = {
          id: working.nextId++,
          customer_id: params[0],
          tx_type: "EARN",
          amount_lyd: params[1],
          points_delta: params[2],
          note: params[3],
          operation_id: params[4],
        };
        working.transactions.push(tx);
        return { rows: [tx] };
      }
      throw new Error("Unexpected SQL in test: " + sql);
    };
    const result = await fn(query);
    Object.assign(state, working);
    return result;
  };

  const payload = {
    customerId: 1, amountLyd: "25.50", pointsPerLyd: 1, multiplier: 1,
    note: "شراء", operationId,
  };
  const first = await applyEarnTransaction(txRunner, payload);
  const duplicate = await applyEarnTransaction(txRunner, payload);
  assert.equal(first.duplicate, false);
  assert.equal(duplicate.duplicate, true);
  assert.equal(first.transaction.id, duplicate.transaction.id);
  assert.equal(state.transactions.length, 1);
  assert.equal(state.customer.points, 5);
  assert.equal(state.customer.total_spent_lyd, "25.50");

  await assert.rejects(
    () => applyEarnTransaction(txRunner, { ...payload, amountLyd: "30.00" }),
    (err) => err.status === 409
  );
  assert.equal(state.transactions.length, 1);
  assert.equal(state.customer.total_spent_lyd, "25.50");
});

test("EARN refund that would create a negative points balance is rejected before writes", async () => {
  const calls = [];
  const customer = { id: 2, points: 5, total_spent_lyd: "10.00" };
  const query = async (sql) => {
    calls.push(sql);
    if (sql.includes("FROM customers") && sql.includes("FOR UPDATE")) return { rows: [customer] };
    if (sql.includes("FROM transactions") && (sql.includes("WHERE id=$1") || sql.includes("WHERE id = $1"))) {
      return { rows: [{ id: 8, customer_id: 2, tx_type: "EARN", amount_lyd: "10.00", points_delta: 10 }] };
    }
    if (sql.includes("WHERE reference_tx_id")) return { rows: [] };
    throw new Error("Unexpected SQL in refund rejection test: " + sql);
  };
  await assert.rejects(
    () => applyRefundReversal((fn) => fn(query), { customerId: 2, transactionId: 8 }),
    (err) => err.status === 409 && /لم يتم إجراء أي تغيير/.test(err.message)
  );
  assert.equal(calls.some((sql) => sql.includes("UPDATE customers")), false);
  assert.equal(calls.some((sql) => sql.includes("INSERT INTO transactions")), false);
});

test("REFUND of REDEEM restores points without changing lifetime purchase spending", async () => {
  let customer = { id: 3, points: 40, total_spent_lyd: "120.00", tier: "برونزي" };
  let refundInsertParams = null;
  const query = async (sql, params) => {
    if (sql.includes("FROM customers") && sql.includes("FOR UPDATE")) return { rows: [{ ...customer }] };
    if (sql.includes("FROM transactions") && (sql.includes("WHERE id=$1") || sql.includes("WHERE id = $1"))) {
      return { rows: [{ id: 9, customer_id: 3, tx_type: "REDEEM", amount_lyd: "20.00", points_delta: -200 }] };
    }
    if (sql.includes("WHERE reference_tx_id")) return { rows: [] };
    if (sql.includes("FROM vouchers") && sql.includes("source_transaction_id")) return { rows: [] };
    if (sql.includes("UPDATE customers")) {
      customer = { ...customer, points: params[0], total_spent_lyd: params[1], tier: params[2] };
      return { rows: [{ ...customer }] };
    }
    if (sql.includes("INSERT INTO transactions")) {
      refundInsertParams = params;
      return { rows: [{ id: 10, customer_id: 3, tx_type: "REFUND", amount_lyd: params[1], points_delta: params[2] }] };
    }
    throw new Error("Unexpected SQL in redeem refund test: " + sql);
  };
  const result = await applyRefundReversal((fn) => fn(query), { customerId: 3, transactionId: 9 });
  assert.equal(result.customer.points, 240);
  assert.equal(result.customer.total_spent_lyd, "120.00");
  assert.equal(refundInsertParams[1], "20.00");
  assert.equal(refundInsertParams[2], 200);
});

test("QR token creation rolls back when QR history insert fails", async () => {
  const original = { id: 4, qr_token: null, qr_status: "ACTIVE", qr_created_at: null, qr_revoked_at: null };
  let persisted = { ...original };
  let history = [];
  const txRunner = async (fn) => {
    let working = { ...persisted };
    let pendingHistory = [...history];
    const query = async (sql, params) => {
      if (sql.includes("FROM customers") && sql.includes("FOR UPDATE")) return { rows: [{ ...working }] };
      if (sql.includes("UPDATE customers")) {
        working = { ...working, qr_token: params[0], qr_status: "ACTIVE" };
        return { rows: [{ ...working }] };
      }
      if (sql.includes("INSERT INTO customer_qr_history")) throw new Error("simulated history failure");
      throw new Error("Unexpected QR SQL: " + sql);
    };
    const result = await fn(query);
    persisted = working;
    history = pendingHistory;
    return result;
  };
  await assert.rejects(
    () => ensureCustomerQr(txRunner, 4, "TEST"),
    /simulated history failure/
  );
  assert.deepEqual(persisted, original);
  assert.deepEqual(history, []);
});

test("phone lookup reports multiple normalized candidates instead of choosing the first", async () => {
  const sql = async (strings) => {
    if (strings.join("?").includes("phone = ANY")) {
      return [
        { id: 1, phone: "0911234567" },
        { id: 2, phone: "+218911234567" },
      ];
    }
    return [];
  };
  const result = await identifyCustomer(sql, { phone: "0911234567" });
  assert.equal(result.ok, false);
  assert.equal(result.status, 409);
});

test("customer card and cashier explain the voucher rule while registration keeps registration-specific requirements", () => {
  const registration = renderRegistrationPage({ brandName: "نفائس الدار", currency: "د.ل" });
  const customer = renderCustomerPage({ brandName: "نفائس الدار", currency: "د.ل" });
  const staff = renderStaffPage({ brandName: "نفائس الدار", currency: "د.ل" });

  // Voucher education belongs on the customer card and cashier surfaces, not the
  // registration form. The registration test below focuses on its own contract.
  for (const html of [customer, staff]) {
    assert.match(html, /200 نقطة/);
    assert.match(html, /100/);
  }
  assert.match(staff, /step="200"/);
  assert.match(staff, /s-voucher-preview/);

  assert.doesNotMatch(registration, /otp|SMS_OTP/i);
  assert.match(registration, /0915951442/);
  assert.match(registration, /سيتي مول -الدريبي/);
  assert.match(staff, /0915951442/);
  assert.match(staff, /سيتي مول -الدريبي/);
  assert.match(customer, /0915951442/);
  assert.match(customer, /سيتي مول -الدريبي/);
  assert.doesNotMatch(registration, /verify.*phone|phone.*verify/i);
  assert.match(registration, /id="r-pin"/);
  assert.match(registration, /id="r-pin-confirm"/);
  assert.match(registration, /registration-bonus-message/);
  assert.match(registration, /25 نقطة/);
  assert.doesNotMatch(customer, /تحميل QR|طباعة QR/);
  assert.doesNotMatch(registration, /تحميل QR|طباعة QR/);
  assert.ok(registration.includes("/api/register"));
});


test("active application and canonical schema contain no OTP endpoint, config, or data model", async () => {
  const [backend, frontend, schema] = await Promise.all([
    readFile(new URL("../src/index.js", import.meta.url), "utf8"),
    readFile(new URL("../src/ui.js", import.meta.url), "utf8"),
    readFile(new URL("../schema.sql", import.meta.url), "utf8"),
  ]);
  const activeOtpReferences = /SMS_OTP_REQUIRED|SMS_OTP_WEBHOOK_URL|SMS_OTP_WEBHOOK_TOKEN|\/api\/register\/otp\/send|phone_otp_challenges|otp_code/i;
  assert.doesNotMatch(backend, activeOtpReferences);
  assert.doesNotMatch(frontend, /otp|SMS_OTP/i);
  assert.doesNotMatch(schema, /phone_otp_challenges|otp_code|SMS_OTP/i);
});

test("QR generation refuses non-transactional callers", async () => {
  await assert.rejects(
    () => ensureCustomerQr(null, 4, "TEST"),
    /transaction runner is required/i
  );
});


test("REDEEM is idempotent and rejects an operation ID reused with changed points", async () => {
  const state = {
    customer: { id: 5, points: 500, total_spent_lyd: "0.00", tier: "فضي" },
    transactions: [],
    vouchers: [],
    nextId: 1,
  };
  const txRunner = async (fn) => {
    const working = structuredClone(state);
    const query = async (sql, params) => {
      if (sql.includes("FROM customers") && sql.includes("FOR UPDATE")) {
        return { rows: [{ ...working.customer }] };
      }
      if (sql.includes("FROM transactions WHERE operation_id")) {
        return { rows: working.transactions.filter((tx) => tx.operation_id === params[0]) };
      }
      if (sql.includes("FROM vouchers") && sql.includes("issue_operation_id")) {
        return { rows: working.vouchers.filter((voucher) => voucher.issue_operation_id === params[0]) };
      }
      if (sql.includes("UPDATE customers")) {
        working.customer = { ...working.customer, points: params[0], tier: params[1] };
        return { rows: [{ ...working.customer }] };
      }
      if (sql.includes("INSERT INTO transactions")) {
        const tx = {
          id: working.nextId++,
          customer_id: params[0],
          tx_type: "REDEEM",
          amount_lyd: params[1],
          points_delta: params[2],
          note: params[3],
          operation_id: params[4],
        };
        working.transactions.push(tx);
        return { rows: [tx] };
      }
      if (sql.includes("INSERT INTO vouchers")) {
        const voucher = {
          id: params[0],
          voucher_code: params[1],
          customer_id: params[2],
          source_transaction_id: params[3],
          issue_operation_id: params[4],
          issue_ordinal: params[5],
          face_value_lyd: 100,
          remaining_value_lyd: 100,
          status: "AVAILABLE",
        };
        working.vouchers.push(voucher);
        return { rows: [voucher] };
      }
      if (sql.includes("INSERT INTO voucher_events")) return { rows: [] };
      throw new Error("Unexpected SQL in REDEEM idempotency test: " + sql);
    };
    const result = await fn(query);
    Object.assign(state, working);
    return result;
  };

  const payload = {
    customerId: 5,
    pointsToRedeem: 200,
    note: "اختبار قسيمة مشتريات",
    operationId: "33333333-3333-4333-8333-333333333333",
  };
  const first = await applyRedeemTransaction(txRunner, payload);
  const duplicate = await applyRedeemTransaction(txRunner, payload);
  assert.equal(first.duplicate, false);
  assert.equal(duplicate.duplicate, true);
  assert.equal(first.transaction.id, duplicate.transaction.id);
  assert.equal(first.discountLyd, 100);
  assert.equal(first.voucherCount, 1);
  assert.equal(first.voucherValueLyd, 100);
  assert.equal(state.customer.points, 300);
  assert.equal(state.transactions.length, 1);

  await assert.rejects(
    () => applyRedeemTransaction(txRunner, {
      ...payload, pointsToRedeem: 100,
      operationId: "44444444-4444-4444-8444-444444444444",
    }),
    (err) => err.status === 400
  );
  await assert.rejects(
    () => applyRedeemTransaction(txRunner, { ...payload, pointsToRedeem: 400 }),
    (err) => err.status === 409
  );
  assert.equal(state.customer.points, 300);
  assert.equal(state.transactions.length, 1);
});
