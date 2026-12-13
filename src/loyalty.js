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

export async function applyEarnTransaction(sql, { customerId, amountLyd, pointsPerLyd, multiplier, note }) {
  const cleanAmount = roundMoney(amountLyd);
  const earnedPoints = calculateEarnedPoints(cleanAmount, pointsPerLyd, multiplier);

  await sql`BEGIN`;
  try {
    const locked = await sql`
      SELECT id, points, total_spent_lyd
      FROM customers
      WHERE id = ${customerId}
      FOR UPDATE
    `;
    if (locked.length === 0) {
      throw Object.assign(new Error("العميل غير موجود."), { status: 404 });
    }

    const newPoints = Number(locked[0].points || 0) + earnedPoints;
    const newSpent = roundMoney(Number(locked[0].total_spent_lyd || 0) + cleanAmount);
    const tierInfo = computeTier(newPoints);

    const updatedRows = await sql`
      UPDATE customers
      SET points = ${newPoints},
          total_spent_lyd = ${newSpent},
          tier = ${tierInfo.tier}
      WHERE id = ${customerId}
      RETURNING *
    `;

    const txRows = await sql`
      INSERT INTO transactions (customer_id, tx_type, amount_lyd, points_delta, note)
      VALUES (${customerId}, 'EARN', ${cleanAmount}, ${earnedPoints}, ${note})
      RETURNING id, tx_type, amount_lyd, points_delta, note, created_at
    `;

    await sql`COMMIT`;
    return { customer: updatedRows[0], earnedPoints, transaction: txRows[0] };
  } catch (err) {
    await sql`ROLLBACK`.catch(() => {});
    throw err;
  }
}

export async function applyRedeemTransaction(sql, { customerId, pointsToRedeem, lydPerPoint, note }) {
  const pts = parseInt(pointsToRedeem, 10);
  await sql`BEGIN`;
  try {
    const locked = await sql`
      SELECT id, points
      FROM customers
      WHERE id = ${customerId}
      FOR UPDATE
    `;
    if (locked.length === 0) {
      throw Object.assign(new Error("العميل غير موجود."), { status: 404 });
    }
    if (Number(locked[0].points || 0) < pts) {
      throw Object.assign(new Error("رصيد النقاط غير كافٍ."), { status: 400 });
    }

    const discountLyd = roundMoney(pts * Number(lydPerPoint));
    const newPoints = Number(locked[0].points || 0) - pts;
    const tierInfo = computeTier(newPoints);

    const updatedRows = await sql`
      UPDATE customers
      SET points = ${newPoints},
          tier = ${tierInfo.tier}
      WHERE id = ${customerId}
      RETURNING *
    `;

    const txRows = await sql`
      INSERT INTO transactions (customer_id, tx_type, amount_lyd, points_delta, note)
      VALUES (${customerId}, 'REDEEM', ${discountLyd}, ${-pts}, ${note})
      RETURNING id, tx_type, amount_lyd, points_delta, note, created_at
    `;

    await sql`COMMIT`;
    return { customer: updatedRows[0], redeemedPoints: pts, discountLyd, transaction: txRows[0] };
  } catch (err) {
    await sql`ROLLBACK`.catch(() => {});
    throw err;
  }
}

export async function applyRefundReversal(sql, { customerId, transactionId, note }) {
  await sql`BEGIN`;
  try {
    const txLookup = transactionId
      ? await sql`
          SELECT id, tx_type, amount_lyd, points_delta
          FROM transactions
          WHERE id = ${Number(transactionId)} AND customer_id = ${customerId}
        `
      : await sql`
          SELECT id, tx_type, amount_lyd, points_delta
          FROM transactions
          WHERE customer_id = ${customerId} AND tx_type IN ('EARN', 'REDEEM')
          ORDER BY id DESC
          LIMIT 1
        `;

    if (txLookup.length === 0) {
      throw Object.assign(new Error("لم يتم العثور على عملية قابلة للعكس لهذا العميل."), { status: 404 });
    }

    const origTx = txLookup[0];
    const existingReversal = await sql`
      SELECT id FROM transactions WHERE reference_tx_id = ${origTx.id} LIMIT 1
    `;
    if (existingReversal.length > 0) {
      throw Object.assign(new Error("تم عكس هذه العملية مسبقاً."), { status: 409 });
    }

    const locked = await sql`
      SELECT id, points, total_spent_lyd
      FROM customers
      WHERE id = ${customerId}
      FOR UPDATE
    `;

    const reversalDelta = -Number(origTx.points_delta || 0);
    const currentPoints = Number(locked[0].points || 0);
    const nextPoints = Math.max(0, currentPoints + reversalDelta);
    const spentDelta =
      origTx.tx_type === "EARN" ? -roundMoney(origTx.amount_lyd) : 0;
    const nextSpent = Math.max(0, roundMoney(Number(locked[0].total_spent_lyd || 0) + spentDelta));
    const tierInfo = computeTier(nextPoints);

    const updatedRows = await sql`
      UPDATE customers
      SET points = ${nextPoints},
          total_spent_lyd = ${nextSpent},
          tier = ${tierInfo.tier}
      WHERE id = ${customerId}
      RETURNING *
    `;

    const refundNote = note || `عكس عملية #${origTx.id} (${origTx.tx_type})`;
    const txRows = await sql`
      INSERT INTO transactions (customer_id, tx_type, amount_lyd, points_delta, note, reference_tx_id)
      VALUES (${customerId}, 'REFUND', ${roundMoney(origTx.amount_lyd)}, ${reversalDelta}, ${refundNote}, ${origTx.id})
      RETURNING id, tx_type, amount_lyd, points_delta, note, created_at
    `;

    await sql`COMMIT`;
    return {
      customer: updatedRows[0],
      reversedPoints: reversalDelta,
      reversedTxId: origTx.id,
      transaction: txRows[0],
    };
  } catch (err) {
    await sql`ROLLBACK`.catch(() => {});
    throw err;
  }
}