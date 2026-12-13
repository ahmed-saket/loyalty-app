export function roundMoney(value) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

export function computeTier(points) {
  const pts = Math.max(0, Number(points || 0));
  if (pts >= 1000) return { tier: "ذهبي", nextTier: null, min: 1000, max: 1000 };
  if (pts >= 300) return { tier: "فضي", nextTier: "ذهبي", min: 300, max: 1000 };
  return { tier: "برونزي", nextTier: "فضي", min: 0, max: 300 };
}

export function calculateEarnedPoints(amountLyd, pointsPerLyd, multiplier = 1) {
  const mult = Number(multiplier) === 2 ? 2 : 1;
  return Math.max(1, Math.round(Number(amountLyd) * Number(pointsPerLyd) * mult));
}

async function runTx(txRunner, fn) {
  if (typeof txRunner !== "function") {
    throw new Error("Transaction runner is required.");
  }
  return txRunner(fn);
}

export async function applyEarnTransaction(txRunner, { customerId, amountLyd, pointsPerLyd, multiplier, note }) {
  const cleanAmount = roundMoney(amountLyd);
  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
    throw Object.assign(new Error("يرجى إدخال قيمة فاتورة صحيحة أكبر من صفر."), { status: 400 });
  }
  const earnedPoints = calculateEarnedPoints(cleanAmount, pointsPerLyd, multiplier);

  return runTx(txRunner, async (query) => {
    const locked = await query(
      `SELECT id, points, total_spent_lyd
       FROM customers
       WHERE id = $1
       FOR UPDATE`,
      [customerId]
    );
    if (locked.rows.length === 0) {
      throw Object.assign(new Error("العميل غير موجود."), { status: 404 });
    }

    const newPoints = Number(locked.rows[0].points || 0) + earnedPoints;
    const newSpent = roundMoney(Number(locked.rows[0].total_spent_lyd || 0) + cleanAmount);
    const tierInfo = computeTier(newPoints);

    const updated = await query(
      `UPDATE customers
       SET points = $1,
           total_spent_lyd = $2,
           tier = $3
       WHERE id = $4
       RETURNING *`,
      [newPoints, newSpent, tierInfo.tier, customerId]
    );

    const tx = await query(
      `INSERT INTO transactions (customer_id, tx_type, amount_lyd, points_delta, note)
       VALUES ($1, 'EARN', $2, $3, $4)
       RETURNING id, tx_type, amount_lyd, points_delta, note, created_at`,
      [customerId, cleanAmount, earnedPoints, note]
    );

    return { customer: updated.rows[0], earnedPoints, transaction: tx.rows[0] };
  });
}

export async function applyRedeemTransaction(txRunner, { customerId, pointsToRedeem, lydPerPoint, note }) {
  const pts = Number(pointsToRedeem);
  if (!Number.isSafeInteger(pts) || pts <= 0) {
    throw Object.assign(new Error("يرجى إدخال عدد نقاط صحيح للاستبدال."), { status: 400 });
  }

  return runTx(txRunner, async (query) => {
    const locked = await query(
      `SELECT id, points
       FROM customers
       WHERE id = $1
       FOR UPDATE`,
      [customerId]
    );
    if (locked.rows.length === 0) {
      throw Object.assign(new Error("العميل غير موجود."), { status: 404 });
    }
    if (Number(locked.rows[0].points || 0) < pts) {
      throw Object.assign(new Error("رصيد النقاط غير كافٍ."), { status: 400 });
    }

    const discountLyd = roundMoney(pts * Number(lydPerPoint));
    const newPoints = Number(locked.rows[0].points || 0) - pts;
    const tierInfo = computeTier(newPoints);

    const updated = await query(
      `UPDATE customers
       SET points = $1,
           tier = $2
       WHERE id = $3
       RETURNING *`,
      [newPoints, tierInfo.tier, customerId]
    );

    const tx = await query(
      `INSERT INTO transactions (customer_id, tx_type, amount_lyd, points_delta, note)
       VALUES ($1, 'REDEEM', $2, $3, $4)
       RETURNING id, tx_type, amount_lyd, points_delta, note, created_at`,
      [customerId, discountLyd, -pts, note]
    );

    return { customer: updated.rows[0], redeemedPoints: pts, discountLyd, transaction: tx.rows[0] };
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
    // Lock customer first to serialize concurrent refunds and balance updates.
    const locked = await query(
      `SELECT id, points, total_spent_lyd
       FROM customers
       WHERE id = $1
       FOR UPDATE`,
      [customerId]
    );
    if (locked.rows.length === 0) {
      throw Object.assign(new Error("العميل غير موجود."), { status: 404 });
    }

    const txLookup = targetTxId
      ? await query(
          `SELECT id, tx_type, amount_lyd, points_delta
           FROM transactions
           WHERE id = $1 AND customer_id = $2`,
          [targetTxId, customerId]
        )
      : await query(
          `SELECT id, tx_type, amount_lyd, points_delta
           FROM transactions
           WHERE customer_id = $1 AND tx_type IN ('EARN', 'REDEEM')
           ORDER BY id DESC
           LIMIT 1`,
          [customerId]
        );

    if (txLookup.rows.length === 0) {
      throw Object.assign(new Error("لم يتم العثور على عملية قابلة للعكس لهذا العميل."), { status: 404 });
    }

    const origTx = txLookup.rows[0];
    if (origTx.tx_type !== "EARN" && origTx.tx_type !== "REDEEM") {
      throw Object.assign(new Error("لا يمكن عكس عملية من هذا النوع."), { status: 400 });
    }

    const existingReversal = await query(
      `SELECT id FROM transactions WHERE reference_tx_id = $1 LIMIT 1`,
      [origTx.id]
    );
    if (existingReversal.rows.length > 0) {
      throw Object.assign(new Error("تم عكس هذه العملية مسبقاً."), { status: 409 });
    }

    const reversalDelta = -Number(origTx.points_delta || 0);
    const currentPoints = Number(locked.rows[0].points || 0);
    const nextPoints = Math.max(0, currentPoints + reversalDelta);
    const spentDelta = origTx.tx_type === "EARN" ? -roundMoney(origTx.amount_lyd) : 0;
    const nextSpent = Math.max(0, roundMoney(Number(locked.rows[0].total_spent_lyd || 0) + spentDelta));
    const tierInfo = computeTier(nextPoints);

    const updated = await query(
      `UPDATE customers
       SET points = $1,
           total_spent_lyd = $2,
           tier = $3
       WHERE id = $4
       RETURNING *`,
      [nextPoints, nextSpent, tierInfo.tier, customerId]
    );

    const refundNote = note || `عكس عملية #${origTx.id} (${origTx.tx_type})`;
    let tx;
    try {
      tx = await query(
        `INSERT INTO transactions (customer_id, tx_type, amount_lyd, points_delta, note, reference_tx_id)
         VALUES ($1, 'REFUND', $2, $3, $4, $5)
         RETURNING id, tx_type, amount_lyd, points_delta, note, reference_tx_id, created_at`,
        [customerId, roundMoney(origTx.amount_lyd), reversalDelta, refundNote, origTx.id]
      );
    } catch (err) {
      if (err && err.code === "23505") {
        throw Object.assign(new Error("تم عكس هذه العملية مسبقاً."), { status: 409 });
      }
      if (err && err.code === "23514") {
        console.error(
          JSON.stringify({
            event: "tx_type_constraint_violation",
            constraint: err.constraint || "transactions_tx_type_check",
            message: err.message,
          })
        );
        throw Object.assign(
          new Error("قيد قاعدة البيانات يمنع تسجيل المرتجع (REFUND). يرجى تشغيل ترحيل قاعدة البيانات."),
          { status: 503 }
        );
      }
      throw err;
    }

    return {
      customer: updated.rows[0],
      reversedPoints: reversalDelta,
      reversedTxId: origTx.id,
      transaction: tx.rows[0],
    };
  });
}