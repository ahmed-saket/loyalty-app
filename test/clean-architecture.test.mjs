import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  moneyToCents,
  formatCents,
  roundMoney,
} from "../src/domain/value-objects/money.js";
import { calculateEarnedPoints, isJanuary2027RegistrationBonusEligible } from "../src/domain/policies/loyalty-policy.js";
import {
  calculateVoucherRedemption,
  calculateVoucherApplication,
  assertVoucherCanBeCancelledOnReversal,
} from "../src/domain/policies/voucher-policy.js";
import { validateSaleInvoiceInput } from "../src/domain/entities/invoice.js";
import { makeEarnPointsUseCase } from "../src/application/use-cases/earn-points.js";
import { makeRedeemPointsUseCase } from "../src/application/use-cases/redeem-points.js";
import { makeRefundTransactionUseCase } from "../src/application/use-cases/refund-transaction.js";
import { makeCreateSaleInvoiceUseCase } from "../src/application/use-cases/create-sale-invoice.js";
import { makeRegisterCustomerUseCase } from "../src/application/use-cases/register-customer.js";
import { makeLoginCustomerUseCase } from "../src/application/use-cases/login-customer.js";
import { makeManageVoucherUseCase } from "../src/application/use-cases/manage-voucher.js";
import { makeGenerateManagerReportUseCase } from "../src/application/use-cases/generate-manager-report.js";

const srcRoot = resolve(fileURLToPath(new URL("../src", import.meta.url)));

function walkJs(dir) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) results.push(...walkJs(full));
    else if (full.endsWith(".js")) results.push(full);
  }
  return results;
}

function importsOf(filePath) {
  const text = readFileSync(filePath, "utf8");
  return [...text.matchAll(/(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g)].map((m) => m[1]);
}

test("domain layer has zero external, infrastructure, application, or presentation imports", () => {
  const files = walkJs(join(srcRoot, "domain"));
  assert.ok(files.length >= 8);
  for (const file of files) {
    for (const specifier of importsOf(file)) {
      assert.ok(specifier.startsWith("."), `${file} must only use relative imports, found ${specifier}`);
      const target = resolve(join(file, ".."), specifier);
      assert.ok(target.startsWith(join(srcRoot, "domain")), `${file} must not import outside domain: ${specifier}`);
    }
  }
});

test("application layer depends only on domain and application modules (no SQL, Neon, HTTP, or Cloudflare)", () => {
  const files = walkJs(join(srcRoot, "application"));
  assert.ok(
    files.some((file) => file.endsWith("/ports/unit-of-work.js")),
    "application layer must retain its active unit-of-work port"
  );
  for (const useCase of [
    "register-customer",
    "login-customer",
    "earn-points",
    "redeem-points",
    "refund-transaction",
    "create-sale-invoice",
    "manage-voucher",
    "generate-manager-report",
  ]) {
    assert.ok(
      files.some((file) => file.endsWith(`/use-cases/${useCase}.js`)),
      `application layer is missing use case: ${useCase}`
    );
  }
  for (const file of files) {
    const code = readFileSync(file, "utf8");
    for (const specifier of importsOf(file)) {
      assert.ok(specifier.startsWith("."), `${file} must only use relative imports, found ${specifier}`);
      const target = resolve(join(file, ".."), specifier);
      const allowed = target.startsWith(join(srcRoot, "domain")) || target.startsWith(join(srcRoot, "application"));
      assert.ok(allowed, `${file} imports forbidden layer: ${specifier}`);
    }
    assert.equal(/\bSELECT\s+.*FROM\s+/i.test(code), false, `${file} must not contain raw SQL SELECT`);
    assert.equal(/\bINSERT\s+INTO\s+/i.test(code), false, `${file} must not contain raw SQL INSERT`);
    assert.equal(/\bUPDATE\s+.*SET\s+/i.test(code), false, `${file} must not contain raw SQL UPDATE`);
    assert.equal(/@neondatabase\/serverless/.test(code), false, `${file} must not reference Neon`);
  }
});

test("composition root src/index.js stays lightweight and delegates to routes", () => {
  const code = readFileSync(join(srcRoot, "index.js"), "utf8");
  assert.ok(code.split("\n").length <= 80, "src/index.js should remain a compact composition root");
  assert.equal(/@neondatabase\/serverless/.test(code), false);
  assert.equal(/\bSELECT\s+.*FROM\s+/i.test(code), false);
  assert.ok(code.includes("createContainer"));
});

test("domain money, loyalty, voucher, and invoice policies run cleanly without DB", () => {
  assert.equal(moneyToCents("12.34"), 1234n);
  assert.equal(formatCents(1234n), "12.34");
  assert.equal(roundMoney("19.995"), 20);
  assert.equal(calculateEarnedPoints("14.99", null, 1), 2);
  assert.equal(calculateEarnedPoints("15.00", null, 2), 6);
  assert.equal(isJanuary2027RegistrationBonusEligible("2027-01-15"), true);
  assert.equal(isJanuary2027RegistrationBonusEligible("2026-12-31"), false);

  const redemption = calculateVoucherRedemption(400);
  assert.equal(redemption.voucherCount, 2);
  assert.equal(redemption.discountCents, 20000n);
  assert.throws(() => calculateVoucherRedemption(150));

  const applied = calculateVoucherApplication({ status: "AVAILABLE", remaining_value_lyd: "100.00" }, 4000n);
  assert.equal(applied.appliedCents, 4000n);
  assert.equal(applied.nextStatus, "PARTIALLY_USED");
  assert.throws(() => assertVoucherCanBeCancelledOnReversal({
    face_value_lyd: "100.00",
    remaining_value_lyd: "60.00",
    status: "PARTIALLY_USED",
  }));

  const invoiceInput = validateSaleInvoiceInput({
    amountLyd: "100.00",
    discountLyd: "10.00",
    voucherCode: "nfd-abc",
    multiplier: 2,
    paymentMethod: "card",
    operationId: "11111111-1111-4111-8111-111111111111",
  });
  assert.equal(invoiceInput.afterDiscountCents, 9000n);
  assert.equal(invoiceInput.cleanVoucherCode, "NFD-ABC");
  assert.equal(invoiceInput.method, "CARD");
  assert.equal(invoiceInput.pointsMultiplier, 2);
});

test("application use cases run with mocked UnitOfWork and roll back on failure", async () => {
  let state = { customer: { id: 1, points: 295, total_spent_lyd: "100.00", tier: "برونزي" }, txs: [], vouchers: [], events: [] };
  let rolledBack = 0;

  const unitOfWork = {
    async run(fn) {
      const snapshot = structuredClone(state);
      try {
        return await fn({
          customers: {
            findByIdForUpdate: async (id) => (id === state.customer.id ? { ...state.customer } : null),
            findByPhonesForUpdate: async () => [],
            insertCustomer: async (data) => {
              state.customer = { id: 2, points: 0, total_spent_lyd: "0.00", ...data };
              return { ...state.customer };
            },
            updateBalanceAndTier: async ({ points, totalSpentLyd, tier }) => {
              state.customer = {
                ...state.customer,
                points,
                ...(totalSpentLyd !== null ? { total_spent_lyd: totalSpentLyd } : {}),
                tier,
              };
              return { ...state.customer };
            },
            addBonusPointsAndTier: async ({ bonusPoints, tier }) => {
              state.customer.points += bonusPoints;
              state.customer.tier = tier;
              return { ...state.customer };
            },
            recordQrHistory: async () => {},
            recordPinAudit: async () => {},
            getShopDate: async () => "2027-01-10",
          },
          transactions: {
            findByOperationId: async (opId) => state.txs.find((t) => t.operation_id === opId) || null,
            findByIdAndCustomerForUpdate: async (id, cid) => state.txs.find((t) => t.id === id && t.customer_id === cid) || null,
            findReversalByReferenceId: async (ref) => state.txs.find((t) => t.reference_tx_id === ref) || null,
            insertEarn: async (p) => {
              const row = { id: state.txs.length + 1, tx_type: "EARN", customer_id: p.customerId, amount_lyd: p.amountLyd, points_delta: p.pointsDelta, note: p.note, operation_id: p.operationId, invoice_id: p.invoiceId || null };
              state.txs.push(row);
              return row;
            },
            insertRedeem: async (p) => {
              const row = { id: state.txs.length + 1, tx_type: "REDEEM", customer_id: p.customerId, amount_lyd: p.amountLyd, points_delta: p.pointsDelta, note: p.note, operation_id: p.operationId };
              state.txs.push(row);
              return row;
            },
            insertBonus: async (p) => {
              const row = { id: state.txs.length + 1, tx_type: "BONUS", customer_id: p.customerId, amount_lyd: "0.00", points_delta: p.pointsDelta, note: p.note, operation_id: p.operationId };
              state.txs.push(row);
              return row;
            },
            insertRefund: async (p) => {
              const row = { id: state.txs.length + 1, tx_type: "REFUND", customer_id: p.customerId, amount_lyd: p.amountLyd, points_delta: p.pointsDelta, note: p.note, reference_tx_id: p.referenceTxId };
              state.txs.push(row);
              return row;
            },
          },
          invoices: {
            findByOperationIdForUpdate: async () => null,
            findByIdAndCustomerForUpdate: async () => null,
            insertInvoice: async (p) => ({ id: 10, ...p, status: "COMPLETED", amount_collected_lyd: p.eligiblePurchaseLyd }),
            insertPayment: async () => {},
            markRefunded: async () => {},
            insertInvoiceRefund: async () => {},
          },
          vouchers: {
            findByIssueOperation: async (opId) => state.vouchers.filter((v) => v.issue_operation_id === opId),
            findBySourceTransactionForUpdate: async (txId) => state.vouchers.filter((v) => v.source_transaction_id === txId),
            listByCustomer: async () => [...state.vouchers],
            insertIssuedVoucher: async (v) => {
              state.vouchers.push({ ...v, face_value_lyd: String(v.faceValueLyd), remaining_value_lyd: String(v.remainingValueLyd), source_transaction_id: v.sourceTransactionId, issue_operation_id: v.issueOperationId });
              return v;
            },
            updateBalanceAndStatus: async ({ voucherId, remainingValueLyd, status }) => {
              const found = state.vouchers.find((v) => v.id === voucherId);
              if (found) { found.remaining_value_lyd = remainingValueLyd; found.status = status; }
            },
            insertEvent: async (ev) => { state.events.push(ev); },
          },
        });
      } catch (err) {
        state = snapshot;
        rolledBack++;
        throw err;
      }
    },
  };

  let seq = 0;
  const idGenerator = { uuid: () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}` };

  // Earn crosses Bronze -> Silver threshold (295 + 5 = 300).
  const earn = makeEarnPointsUseCase({ unitOfWork });
  const earnRes = await earn({ customerId: 1, amountLyd: "25.00", multiplier: 1, note: "purchase", operationId: "11111111-1111-4111-8111-111111111111" });
  assert.equal(earnRes.customer.points, 300);
  assert.equal(earnRes.customer.tier, "فضي");

  // Redeem issues a voucher and lowers tier back to Bronze (300 - 200 = 100).
  const redeem = makeRedeemPointsUseCase({ unitOfWork, idGenerator, voucherCodeGenerator: () => "NFD-TEST" });
  const redeemRes = await redeem({ customerId: 1, pointsToRedeem: 200, note: "voucher", operationId: "22222222-2222-4222-8222-222222222222" });
  assert.equal(redeemRes.customer.points, 100);
  assert.equal(redeemRes.customer.tier, "برونزي");
  assert.equal(redeemRes.vouchers.length, 1);

  // Failing refund of EARN rolls back state cleanly (100 - 5 >= 0 succeeds; test double refund fails + rolls back).
  const refund = makeRefundTransactionUseCase({ unitOfWork, idGenerator });
  await refund({ customerId: 1, transactionId: redeemRes.transaction.id, note: "cancel voucher" });
  assert.equal(state.customer.points, 300);
  assert.equal(state.customer.tier, "فضي");
  await assert.rejects(() => refund({ customerId: 1, transactionId: redeemRes.transaction.id }));
  assert.equal(rolledBack, 1);

  // Sale invoice use case.
  const sale = makeCreateSaleInvoiceUseCase({ unitOfWork, idGenerator });
  const saleRes = await sale({ customerId: 1, amountLyd: "50.00", operationId: "33333333-3333-4333-8333-333333333333" });
  assert.equal(saleRes.earnedPoints, 10);

  // Register customer with January 2027 bonus.
  const register = makeRegisterCustomerUseCase({
    unitOfWork,
    passwordHasher: { hashPin: async () => ({ saltHex: "aa", hashHex: "bb" }) },
    qrTokenGenerator: () => "nfq_test",
  });
  const regRes = await register({
    fullName: "Test User",
    rawPhone: "0912345678",
    pin: "123456",
    pinConfirmation: "123456",
  });
  assert.equal(regRes.bonusPoints, 25);
  assert.equal(regRes.customer.points, 25);

  // Login customer.
  const login = makeLoginCustomerUseCase({
    customerRepository: { findByPhones: async () => [{ id: 2, customer_pin_hash: "bb", customer_pin_salt: "aa", customer_pin_version: "PBKDF2-SHA256-100000-v1" }] },
    passwordVerifier: { verifyPinHash: async () => true },
    rateLimiter: { reserve: async () => ({ allowed: true }), release: async () => {} },
  });
  const loginRes = await login({ rawPhone: "0912345678", rawPin: "123456", clientIp: "1.2.3.4" });
  assert.equal(loginRes.customer.id, 2);

  // Manage voucher cancellation validation.
  const voucherUseCase = makeManageVoucherUseCase({
    voucherRepository: {
      listByCustomer: async () => [],
      cancelRemainingValueByManager: async ({ voucherId }) => ({ id: voucherId, cancelled_value_lyd: "100.00" }),
    },
    idGenerator,
  });
  await assert.rejects(() => voucherUseCase.cancelRemainingBalance({ voucherId: "not-a-uuid", reason: "long enough reason" }));
  await assert.rejects(() => voucherUseCase.cancelRemainingBalance({ voucherId: "44444444-4444-4444-8444-444444444444", reason: "short" }));
  const cancelled = await voucherUseCase.cancelRemainingBalance({
    voucherId: "44444444-4444-4444-8444-444444444444",
    reason: "Valid manager correction reason",
  });
  assert.equal(cancelled.ok, true);

  // Manager report normalization prevents undefined/NaN.
  const reporting = makeGenerateManagerReportUseCase({
    reportRepository: {
      fetchOverview: async () => ({ eligible_purchase_refunds: NaN }),
      fetchAnalytics: async () => [{ day: "2026-12-15", eligible_purchase_refunds: undefined }],
    },
  });
  const overview = await reporting.getOverview({ from: "2026-12-15", to: "2026-12-15", timeZone: "Africa/Tripoli" });
  assert.equal(overview.eligible_purchase_refunds, 0);
  const analytics = await reporting.getAnalytics({ from: "2026-12-15", to: "2026-12-15", timeZone: "Africa/Tripoli" });
  assert.equal(analytics.rows[0].eligible_purchase_refunds, 0);
});
