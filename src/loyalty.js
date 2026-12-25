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

export const ELIGIBLE_LYD_PER_POINT = 5;
export const JANUARY_2027_REGISTRATION_BONUS_POINTS = 25;

export function isJanuary2027RegistrationBonusEligible(shopDate) {
  const date = String(shopDate || "");
  return /^2027-01-(?:0[1-9]|[12]\d|3[01])$/.test(date);
}

export function calculateEarnedPoints(amountLyd, _pointsPerLyd = null, multiplier = 1) {
  const amountCents = moneyToCents(amountLyd);
  if (amountCents < 0n) {
    throw Object.assign(new Error("قيمة الشراء لا يمكن أن تكون سالبة."), { status: 400 });
  }
  const multiplierValue = Number(multiplier) === 2 ? 2n : 1n;
  // Only complete 5 LYD blocks earn points. Fractions are discarded per invoice;
  // no cross-invoice remainder is carried forward.
  const completeBlocks = amountCents / 500n;
  return safeInteger(completeBlocks * multiplierValue);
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

function newVoucherCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return "NFD-" + Array.from(bytes).map((byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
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
    if (discountCents <= 0n || discountCents > MAX_MONEY_CENTS) throw new Error("voucher value outside NUMERIC(14,2)");
    const providedNote = String(note || "").trim();
    cleanNote = providedNote
      ? "إصدار قسائم مشتريات: " + providedNote
      : "إصدار قسائم مشتريات (" + voucherCount + " × " + SHOPPING_VOUCHER_VALUE_LYD + " د.ل)";
    cleanOperationId = validateOperationId(operationId);
  } catch (err) {
    if (err.status) throw err;
    throw Object.assign(new Error("إعداد قيمة القسيمة أو معرّف العملية غير صالح."), { status: 400 });
  }

  return runTx(txRunner, async (query) => {
    const locked = await query("SELECT * FROM customers WHERE id = $1 FOR UPDATE", [customerId]);
    if (locked.rows.length === 0) throw Object.assign(new Error("العميل غير موجود."), { status: 404 });

    const existing = await findOperation(query, cleanOperationId);
    if (existing) {
      if (!matchesOperation(existing, {
        customerId, txType: "REDEEM", amountCents: discountCents, pointsDelta: -pts, note: cleanNote,
      })) throw operationConflict();
      const priorVouchers = await query(
        "SELECT id,voucher_code,face_value_lyd,remaining_value_lyd,status FROM vouchers " +
        "WHERE issue_operation_id=$1 ORDER BY issue_ordinal",
        [cleanOperationId]
      );
      return {
        customer: locked.rows[0],
        redeemedPoints: -Number(existing.points_delta),
        voucherCount,
        voucherValueLyd: SHOPPING_VOUCHER_VALUE_LYD,
        discountLyd: centsToNumber(moneyToCents(existing.amount_lyd)),
        transaction: existing,
        vouchers: priorVouchers.rows,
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

    const issued = [];
    for (let ordinal = 1; ordinal <= voucherCount; ordinal++) {
      const voucherId = crypto.randomUUID();
      const code = newVoucherCode();
      const voucher = await query(
        "INSERT INTO vouchers (id,voucher_code,customer_id,source_transaction_id,issue_operation_id,issue_ordinal," +
        "points_converted,face_value_lyd,remaining_value_lyd,status,issued_by) " +
        "VALUES ($1,$2,$3,$4,$5,$6,200,100,100,'AVAILABLE','CASHIER') " +
        "RETURNING id,voucher_code,face_value_lyd,remaining_value_lyd,status,issued_at",
        [voucherId, code, customerId, inserted.rows[0].id, cleanOperationId, ordinal]
      );
      await query(
        "INSERT INTO voucher_events (event_id,voucher_id,customer_id,event_type,amount_lyd," +
        "previous_balance_lyd,new_balance_lyd,operation_id,actor_role) " +
        "VALUES ($1,$2,$3,'ISSUED',100,0,100,$4,'CASHIER')",
        [crypto.randomUUID(), voucherId, customerId, cleanOperationId + ":" + ordinal + ":ISSUED"]
      );
      issued.push(voucher.rows[0]);
    }

    return {
      customer: updated.rows[0],
      redeemedPoints: pts,
      voucherCount,
      voucherValueLyd: SHOPPING_VOUCHER_VALUE_LYD,
      discountLyd: centsToNumber(discountCents),
      transaction: inserted.rows[0],
      vouchers: issued,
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
    const locked = await query("SELECT * FROM customers WHERE id = $1 FOR UPDATE", [customerId]);
    if (locked.rows.length === 0) throw Object.assign(new Error("العميل غير موجود."), { status: 404 });

    const txLookup = targetTxId
      ? await query(
          "SELECT id,customer_id,tx_type,amount_lyd,points_delta,invoice_id FROM transactions " +
          "WHERE id=$1 AND customer_id=$2 FOR UPDATE",
          [targetTxId,customerId]
        )
      : await query(
          "SELECT id,customer_id,tx_type,amount_lyd,points_delta,invoice_id FROM transactions " +
          "WHERE customer_id=$1 AND tx_type IN ('EARN','REDEEM') " +
          "ORDER BY id DESC LIMIT 1 FOR UPDATE",
          [customerId]
        );

    if (txLookup.rows.length === 0) {
      throw Object.assign(new Error("لم يتم العثور على عملية قابلة للعكس لهذا العميل."), { status: 404 });
    }
    const origTx = txLookup.rows[0];
    if (Number(origTx.customer_id) !== Number(customerId) ||
        (origTx.tx_type !== "EARN" && origTx.tx_type !== "REDEEM")) {
      throw Object.assign(new Error("لا يمكن عكس هذه العملية أو أنها لا تخص هذا العميل."), { status: 400 });
    }

    const existingReversal = await query(
      "SELECT id FROM transactions WHERE reference_tx_id=$1 LIMIT 1",
      [origTx.id]
    );
    if (existingReversal.rows.length > 0) {
      throw Object.assign(new Error("تم عكس هذه العملية مسبقاً."), { status: 409 });
    }

    let invoice = null;
    let restoredVoucherCents = 0n;
    if (origTx.tx_type === "EARN" && origTx.invoice_id) {
      const invoiceRows = await query(
        "SELECT * FROM sales_invoices WHERE id=$1 AND customer_id=$2 FOR UPDATE",
        [origTx.invoice_id,customerId]
      );
      invoice = invoiceRows.rows[0] || null;
      if (!invoice || invoice.status !== "COMPLETED") {
        throw Object.assign(new Error("الفاتورة غير متاحة للمرتجع أو سبق إرجاعها."), { status: 409 });
      }

      const applications = await query(
        "SELECT va.id,va.voucher_id,va.amount_lyd,va.refunded_lyd,v.remaining_value_lyd," +
        "v.face_value_lyd,v.status FROM voucher_applications va " +
        "JOIN vouchers v ON v.id=va.voucher_id WHERE va.invoice_id=$1 FOR UPDATE OF va,v",
        [invoice.id]
      );
      for (const application of applications.rows) {
        const amount = moneyToCents(application.amount_lyd) - moneyToCents(application.refunded_lyd || 0);
        if (amount <= 0n) continue;
        const previous = moneyToCents(application.remaining_value_lyd);
        const face = moneyToCents(application.face_value_lyd);
        const next = previous + amount;
        if (next > face) {
          throw Object.assign(new Error("تعذر إعادة رصيد القسيمة بسبب اختلاف في سجل الرصيد. لم يتم تنفيذ المرتجع."), { status: 409 });
        }
        const status = next === face ? "AVAILABLE" : "PARTIALLY_USED";
        await query(
          "UPDATE vouchers SET remaining_value_lyd=$1::numeric,status=$2 WHERE id=$3",
          [formatCents(next),status,application.voucher_id]
        );
        await query(
          "UPDATE voucher_applications SET refunded_lyd=amount_lyd WHERE id=$1",
          [application.id]
        );
        await query(
          "INSERT INTO voucher_events (event_id,voucher_id,customer_id,event_type,amount_lyd," +
          "previous_balance_lyd,new_balance_lyd,invoice_id,operation_id,actor_role) " +
          "VALUES ($1,$2,$3,'REFUNDED',$4::numeric,$5::numeric,$6::numeric,$7,$8,'CASHIER')",
          [crypto.randomUUID(),application.voucher_id,customerId,formatCents(amount),
           formatCents(previous),formatCents(next),invoice.id,
           "INVOICE_REFUND:" + invoice.id + ":" + application.voucher_id]
        );
        restoredVoucherCents += amount;
      }
    }

    let cancelledVoucherCents = 0n;
    if (origTx.tx_type === "REDEEM") {
      const issued = await query(
        "SELECT id,voucher_code,face_value_lyd,remaining_value_lyd,status FROM vouchers " +
        "WHERE source_transaction_id=$1 FOR UPDATE",
        [origTx.id]
      );
      for (const voucher of issued.rows) {
        const face = moneyToCents(voucher.face_value_lyd);
        const remaining = moneyToCents(voucher.remaining_value_lyd);
        if (remaining !== face || voucher.status === "CANCELLED") {
          throw Object.assign(
            new Error("لا يمكن عكس إصدار القسيمة بعد استخدامها. أعد قيمة القسيمة عبر مرتجع الفاتورة أولاً."),
            { status: 409 }
          );
        }
      }
      for (const voucher of issued.rows) {
        const face = moneyToCents(voucher.face_value_lyd);
        await query(
          "UPDATE vouchers SET remaining_value_lyd=0,status='CANCELLED' WHERE id=$1",
          [voucher.id]
        );
        await query(
          "INSERT INTO voucher_events (event_id,voucher_id,customer_id,event_type,amount_lyd," +
          "previous_balance_lyd,new_balance_lyd,operation_id,actor_role) " +
          "VALUES ($1,$2,$3,'CANCELLED',$4::numeric,$5::numeric,0,$6,'CASHIER')",
          [crypto.randomUUID(),voucher.id,customerId,formatCents(face),formatCents(face),
           "REDEEM_REFUND:" + origTx.id + ":" + voucher.id]
        );
        cancelledVoucherCents += face;
      }
    }

    const reversalDelta = -Number(origTx.points_delta || 0);
    const currentPoints = Number(locked.rows[0].points || 0);
    const nextPoints = currentPoints + reversalDelta;
    if (!Number.isSafeInteger(nextPoints) || nextPoints < 0) {
      throw Object.assign(
        new Error("لا يمكن عكس العملية لأن بعض النقاط قد استُخدمت بالفعل. لم يتم إجراء أي تغيير."),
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
      throw Object.assign(new Error("لا يمكن عكس قيمة الشراء لأن إجمالي الإنفاق المسجل غير كافٍ."), { status: 409 });
    }

    const tierInfo = computeTier(nextPoints);
    const updated = await query(
      "UPDATE customers SET points=$1,total_spent_lyd=$2::numeric,tier=$3 WHERE id=$4 RETURNING *",
      [nextPoints,formatCents(nextSpentCents),tierInfo.tier,customerId]
    );

    const refundNote = String(note || "").trim() ||
      ("عكس عملية #" + origTx.id + " (" + origTx.tx_type + ")");
    let tx;
    try {
      const inserted = await query(
        "INSERT INTO transactions (customer_id,tx_type,amount_lyd,points_delta,note,reference_tx_id,invoice_id) " +
        "VALUES ($1,'REFUND',$2::numeric,$3,$4,$5,$6) " +
        "RETURNING id,customer_id,tx_type,amount_lyd,points_delta,note,reference_tx_id,invoice_id,created_at",
        [customerId,formatCents(moneyToCents(origTx.amount_lyd)),reversalDelta,refundNote,origTx.id,origTx.invoice_id || null]
      );
      tx = inserted.rows[0];
    } catch (err) {
      if (err && err.code === "23505") throw Object.assign(new Error("تم عكس هذه العملية مسبقاً."), { status: 409 });
      if (err && err.code === "23514") {
        throw Object.assign(new Error("قيد قاعدة البيانات يمنع تسجيل المرتجع (REFUND). يرجى التحقق من ترحيلات قاعدة البيانات."), { status: 503 });
      }
      throw err;
    }

    if (invoice) {
      await query("UPDATE sales_invoices SET status='REFUNDED' WHERE id=$1", [invoice.id]);
      await query(
        "INSERT INTO invoice_refunds (invoice_id,refund_transaction_id,operation_id,collected_refunded_lyd,voucher_restored_lyd,created_by) " +
        "VALUES ($1,$2,$3,$4::numeric,$5::numeric,'CASHIER')",
        [invoice.id,tx.id,crypto.randomUUID(),formatCents(moneyToCents(invoice.amount_collected_lyd)),
         formatCents(restoredVoucherCents)]
      );
    }

    return {
      customer: updated.rows[0],
      reversedPoints: reversalDelta,
      reversedTxId: origTx.id,
      restoredVoucherLyd: Number(restoredVoucherCents) / 100,
      cancelledVoucherLyd: Number(cancelledVoucherCents) / 100,
      transaction: tx,
    };
  });
}
