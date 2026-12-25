const RATE_SCALE = 100000000n;
const MONEY_SCALE = 100n;
const MAX_MONEY_CENTS = 99999999999999n;
const MAX_DATABASE_INTEGER = 2147483647;

export const POINTS_PER_SHOPPING_VOUCHER = 200;
export const SHOPPING_VOUCHER_VALUE_LYD = 100;

function decimalToScaled(value, scaleDigits, fieldName = "value") {
  let raw;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(fieldName + " must be finite.");
    raw = value.toFixed(Math.min(10, scaleDigits + 2)).replace(/0+$/, "").replace(/\.$/, "");
  } else {
    raw = String(value ?? "").trim();
  }
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) throw new Error(fieldName + " is not a valid decimal.");
  const negative = match[1] === "-";
  const whole = BigInt(match[2]);
  const fraction = match[3] || "";
  const kept = (fraction + "0".repeat(scaleDigits)).slice(0, scaleDigits);
  let scaled = whole * (10n ** BigInt(scaleDigits)) + BigInt(kept || "0");
  if (fraction.length > scaleDigits && Number(fraction[scaleDigits]) >= 5) scaled += 1n;
  return negative ? -scaled : scaled;
}

function moneyToCents(value) {
  return decimalToScaled(value, 2, "amount");
}

function formatCents(cents) {
  const negative = cents < 0n;
  const absolute = negative ? -cents : cents;
  return (negative ? "-" : "") + (absolute / MONEY_SCALE).toString() + "." +
    String(absolute % MONEY_SCALE).padStart(2, "0");
}

function centsToNumber(cents) {
  const value = Number(cents) / 100;
  if (!Number.isFinite(value)) throw new Error("Money value is outside the supported range.");
  return value;
}

function roundedRatio(numerator, denominator) {
  if (denominator <= 0n) throw new Error("Invalid decimal denominator.");
  return (numerator + denominator / 2n) / denominator;
}

function safeInteger(value, message = "Calculated points exceed the supported range.") {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new Error(message);
  return n;
}

function operationConflict() {
  return Object.assign(
    new Error("معرّف العملية مستخدم بالفعل لعملية مختلفة. يرجى بدء عملية جديدة."),
    { status: 409 }
  );
}

function validateOperationId(value) {
  const id = String(value || "").trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) {
    throw Object.assign(new Error("معرّف العملية غير صالح. يرجى إعادة المحاولة."), { status: 400 });
  }
  return id;
}

export function computeTier(points) {
  const pts = Math.max(0, Number(points || 0));
  if (pts >= 1000) return { tier: "ذهبي", nextTier: null, min: 1000, max: 1000 };
  if (pts >= 300) return { tier: "فضي", nextTier: "ذهبي", min: 300, max: 1000 };
  return { tier: "برونزي", nextTier: "فضي", min: 0, max: 300 };
}

export function roundMoney(value) {
  return centsToNumber(moneyToCents(value));
}

export function calculateEarnedPoints(amountLyd, pointsPerLyd, multiplier = 1) {
  const amountCents = moneyToCents(amountLyd);
  const rateScaled = decimalToScaled(pointsPerLyd, 8, "pointsPerLyd");
  if (amountCents <= 0n || rateScaled <= 0n) {
    throw Object.assign(new Error("قيمة الفاتورة أو إعداد احتساب النقاط غير صالح."), { status: 400 });
  }
  const mult = Number(multiplier) === 2 ? 2n : 1n;
  const calculated = roundedRatio(amountCents * rateScaled * mult, 100n * RATE_SCALE);
  return Math.max(1, safeInteger(calculated));
}

async function runTx(txRunner, fn) {
  if (typeof txRunner !== "function") throw new Error("Transaction runner is required.");
  return txRunner(fn);
}

async function findOperation(query, operationId) {
  const result = await query(
    "SELECT id, customer_id, tx_type, amount_lyd, points_delta, note, operation_id, reference_tx_id, created_at " +
    "FROM transactions WHERE operation_id = $1",
    [operationId]
  );
  return result.rows[0] || null;
}

function matchesOperation(existing, { customerId, txType, amountCents, pointsDelta, note }) {
  try {
    return Number(existing.customer_id) === Number(customerId)
      && existing.tx_type === txType
      && moneyToCents(existing.amount_lyd) === amountCents
      && Number(existing.points_delta) === Number(pointsDelta)
      && String(existing.note || "") === String(note || "");
  } catch {
    return false;
  }
}

export async function applyEarnTransaction(txRunner, {
  customerId, amountLyd, pointsPerLyd, multiplier, note, operationId,
}) {
  let amountCents, earnedPoints, cleanNote, cleanOperationId;
  try {
    amountCents = moneyToCents(amountLyd);
    if (amountCents <= 0n || amountCents > MAX_MONEY_CENTS) throw new Error("invalid amount");
    earnedPoints = calculateEarnedPoints(amountLyd, pointsPerLyd, multiplier);
    cleanNote = String(note || "").trim() || "شراء";
    cleanOperationId = validateOperationId(operationId);
  } catch (err) {
    if (err.status) throw err;
    throw Object.assign(new Error("يرجى إدخال قيمة فاتورة وإعداد نقاط صحيحين وبحد أقصى منزلتين عشريتين."), { status: 400 });
  }

  return runTx(txRunner, async (query) => {
    const locked = await query(
      "SELECT * FROM customers WHERE id = $1 FOR UPDATE",
      [customerId]
    );
    if (locked.rows.length === 0) throw Object.assign(new Error("العميل غير موجود."), { status: 404 });

    const existing = await findOperation(query, cleanOperationId);
    if (existing) {
      if (!matchesOperation(existing, {
        customerId, txType: "EARN", amountCents, pointsDelta: earnedPoints, note: cleanNote,
      })) throw operationConflict();
      return { customer: locked.rows[0], earnedPoints: Number(existing.points_delta), transaction: existing, duplicate: true };
    }

    const currentPoints = Number(locked.rows[0].points || 0);
    const newPoints = currentPoints + earnedPoints;
    if (!Number.isSafeInteger(newPoints) || newPoints < 0 || newPoints > MAX_DATABASE_INTEGER) {
      throw Object.assign(new Error("رصيد النقاط خارج النطاق المسموح."), { status: 409 });
    }

    let newSpentCents;
    try {
      newSpentCents = moneyToCents(locked.rows[0].total_spent_lyd || 0) + amountCents;
    } catch {
      throw Object.assign(new Error("تعذر التحقق من إجمالي إنفاق العميل. يلزم إجراء مطابقة للبيانات."), { status: 409 });
    }
    if (newSpentCents < 0n || newSpentCents > 99999999999999n) {
      throw Object.assign(new Error("إجمالي الإنفاق خارج النطاق المسموح."), { status: 409 });
    }
    const tierInfo = computeTier(newPoints);
    const updated = await query(
      "UPDATE customers SET points = $1, total_spent_lyd = $2::numeric, tier = $3 " +
      "WHERE id = $4 RETURNING *",
      [newPoints, formatCents(newSpentCents), tierInfo.tier, customerId]
    );

    const inserted = await query(
      "INSERT INTO transactions (customer_id, tx_type, amount_lyd, points_delta, note, operation_id) " +
      "VALUES ($1, 'EARN', $2::numeric, $3, $4, $5) " +
      "ON CONFLICT (operation_id) WHERE operation_id IS NOT NULL DO NOTHING " +
      "RETURNING id, customer_id, tx_type, amount_lyd, points_delta, note, operation_id, created_at",
      [customerId, formatCents(amountCents), earnedPoints, cleanNote, cleanOperationId]
    );
    if (inserted.rows.length === 0) throw operationConflict();
    return { customer: updated.rows[0], earnedPoints, transaction: inserted.rows[0], duplicate: false };
  });
}

export async function applyRedeemTransaction(txRunner, {
  customerId, pointsToRedeem, note, operationId,
}) {
  const pts = Number(pointsToRedeem);
  if (!Number.isSafeInteger(pts) || pts <= 0) {
    throw Object.assign(new Error("يرجى إدخال عدد نقاط صحيح للاستبدال."), { status: 400 });
  }
  if (pts % POINTS_PER_SHOPPING_VOUCHER !== 0) {
    throw Object.assign(
      new Error("يمكن استبدال النقاط بمضاعفات 200 فقط. كل 200 نقطة تمنح قسيمة مشتريات بقيمة 100 د.ل."),
      { status: 400 }
    );
  }

  const voucherCount = pts / POINTS_PER_SHOPPING_VOUCHER;
  let discountCents, cleanNote, cleanOperationId;
  try {
    discountCents = BigInt(voucherCount) * BigInt(SHOPPING_VOUCHER_VALUE_LYD) * MONEY_SCALE;
    if (discountCents < 0n || discountCents > MAX_MONEY_CENTS) throw new Error("voucher value outside NUMERIC(14,2)");
    const providedNote = String(note || "").trim();
    cleanNote = providedNote
      ? "قسيمة مشتريات: " + providedNote
      : "قسيمة مشتريات (" + voucherCount + " × " + SHOPPING_VOUCHER_VALUE_LYD + " د.ل)";
    cleanOperationId = validateOperationId(operationId);
  } catch (err) {
    if (err.status) throw err;
    throw Object.assign(new Error("إعداد قيمة القسيمة أو معرّف العملية غير صالح."), { status: 400 });
  }

  return runTx(txRunner, async (query) => {
    const locked = await query(
      "SELECT * FROM customers WHERE id = $1 FOR UPDATE",
      [customerId]
    );
    if (locked.rows.length === 0) throw Object.assign(new Error("العميل غير موجود."), { status: 404 });

    const existing = await findOperation(query, cleanOperationId);
    if (existing) {
      if (!matchesOperation(existing, {
        customerId, txType: "REDEEM", amountCents: discountCents, pointsDelta: -pts, note: cleanNote,
      })) throw operationConflict();
      return {
        customer: locked.rows[0],
        redeemedPoints: -Number(existing.points_delta),
        voucherCount,
        voucherValueLyd: SHOPPING_VOUCHER_VALUE_LYD,
        discountLyd: centsToNumber(moneyToCents(existing.amount_lyd)),
        transaction: existing,
        duplicate: true,
      };
    }

    const currentPoints = Number(locked.rows[0].points || 0);
    if (currentPoints < pts) throw Object.assign(new Error("رصيد النقاط غير كافٍ لإصدار هذه القسائم."), { status: 400 });
    const newPoints = currentPoints - pts;
    const tierInfo = computeTier(newPoints);
    const updated = await query(
      "UPDATE customers SET points = $1, tier = $2 WHERE id = $3 RETURNING *",
      [newPoints, tierInfo.tier, customerId]
    );

    const inserted = await query(
      "INSERT INTO transactions (customer_id, tx_type, amount_lyd, points_delta, note, operation_id) " +
      "VALUES ($1, 'REDEEM', $2::numeric, $3, $4, $5) " +
      "ON CONFLICT (operation_id) WHERE operation_id IS NOT NULL DO NOTHING " +
      "RETURNING id, customer_id, tx_type, amount_lyd, points_delta, note, operation_id, created_at",
      [customerId, formatCents(discountCents), -pts, cleanNote, cleanOperationId]
    );
    if (inserted.rows.length === 0) throw operationConflict();

    return {
      customer: updated.rows[0],
      redeemedPoints: pts,
      voucherCount,
      voucherValueLyd: SHOPPING_VOUCHER_VALUE_LYD,
      discountLyd: centsToNumber(discountCents),
      transaction: inserted.rows[0],
      duplicate: false,
    };
  });
}

export async function applyRefundReversal(txRunner, { customerId, transactionId, note }) {
  let targetTxId = null;
  if (transactionId !== undefined && transactionId !== null && String(transactionId).trim() !== "") {
    targetTxId = Number(transactionId);
    if (!Number.isSafeInteger(targetTxId) || targetTxId <= 0) {
      throw Object.assign(new Error("رقم العملية غير صالح."), { status: 400 });
    }
  }

  return runTx(txRunner, async (query) => {
    const locked = await query(
      "SELECT * FROM customers WHERE id = $1 FOR UPDATE",
      [customerId]
    );
    if (locked.rows.length === 0) throw Object.assign(new Error("العميل غير موجود."), { status: 404 });

    const txLookup = targetTxId
      ? await query(
          "SELECT id, customer_id, tx_type, amount_lyd, points_delta FROM transactions " +
          "WHERE id = $1 AND customer_id = $2 FOR UPDATE",
          [targetTxId, customerId]
        )
      : await query(
          "SELECT id, customer_id, tx_type, amount_lyd, points_delta FROM transactions " +
          "WHERE customer_id = $1 AND tx_type IN ('EARN', 'REDEEM') " +
          "ORDER BY id DESC LIMIT 1 FOR UPDATE",
          [customerId]
        );

    if (txLookup.rows.length === 0) {
      throw Object.assign(new Error("لم يتم العثور على عملية قابلة للعكس لهذا العميل."), { status: 404 });
    }
    const origTx = txLookup.rows[0];
    if (Number(origTx.customer_id) !== Number(customerId)
        || (origTx.tx_type !== "EARN" && origTx.tx_type !== "REDEEM")) {
      throw Object.assign(new Error("لا يمكن عكس هذه العملية أو أنها لا تخص هذا العميل."), { status: 400 });
    }

    const existingReversal = await query(
      "SELECT id FROM transactions WHERE reference_tx_id = $1 LIMIT 1",
      [origTx.id]
    );
    if (existingReversal.rows.length > 0) {
      throw Object.assign(new Error("تم عكس هذه العملية مسبقاً."), { status: 409 });
    }

    const reversalDelta = -Number(origTx.points_delta || 0);
    const currentPoints = Number(locked.rows[0].points || 0);
    const nextPoints = currentPoints + reversalDelta;
    if (!Number.isSafeInteger(nextPoints) || nextPoints < 0) {
      throw Object.assign(
        new Error("لا يمكن عكس عملية الشراء لأن بعض النقاط المكتسبة قد استُخدمت بالفعل. لم يتم إجراء أي تغيير."),
        { status: 409 }
      );
    }

    let nextSpentCents;
    try {
      const currentSpentCents = moneyToCents(locked.rows[0].total_spent_lyd || 0);
      const spentDeltaCents = origTx.tx_type === "EARN" ? -moneyToCents(origTx.amount_lyd) : 0n;
      nextSpentCents = currentSpentCents + spentDeltaCents;
    } catch {
      throw Object.assign(new Error("تعذر التحقق من إنفاق العميل. لم يتم إجراء أي تغيير."), { status: 409 });
    }
    if (nextSpentCents < 0n) {
      throw Object.assign(new Error("لا يمكن عكس قيمة الشراء لأن إجمالي الإنفاق المسجل غير كافٍ. يلزم إجراء مطابقة للبيانات."), { status: 409 });
    }

    const tierInfo = computeTier(nextPoints);
    const updated = await query(
      "UPDATE customers SET points = $1, total_spent_lyd = $2::numeric, tier = $3 " +
      "WHERE id = $4 RETURNING *",
      [nextPoints, formatCents(nextSpentCents), tierInfo.tier, customerId]
    );

    const refundNote = String(note || "").trim() || ("عكس عملية #" + origTx.id + " (" + origTx.tx_type + ")");
    let tx;
    try {
      const inserted = await query(
        "INSERT INTO transactions (customer_id, tx_type, amount_lyd, points_delta, note, reference_tx_id) " +
        "VALUES ($1, 'REFUND', $2::numeric, $3, $4, $5) " +
        "RETURNING id, customer_id, tx_type, amount_lyd, points_delta, note, reference_tx_id, created_at",
        [customerId, formatCents(moneyToCents(origTx.amount_lyd)), reversalDelta, refundNote, origTx.id]
      );
      tx = inserted.rows[0];
    } catch (err) {
      if (err && err.code === "23505") {
        throw Object.assign(new Error("تم عكس هذه العملية مسبقاً."), { status: 409 });
      }
      if (err && err.code === "23514") {
        throw Object.assign(
          new Error("قيد قاعدة البيانات يمنع تسجيل المرتجع (REFUND). يرجى التحقق من ترحيلات قاعدة البيانات."),
          { status: 503 }
        );
      }
      throw err;
    }

    return {
      customer: updated.rows[0],
      reversedPoints: reversalDelta,
      reversedTxId: origTx.id,
      transaction: tx,
    };
  });
}
