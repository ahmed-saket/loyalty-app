import { calculateEarnedPoints } from "./loyalty.js";

const MONEY_SCALE = 100n;
const MAX_MONEY_CENTS = 99999999999999n;
const MAX_POINTS = 2147483647;

function moneyToCents(value) {
  let raw = typeof value === "number" ? value.toFixed(2) : String(value ?? "").trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(raw);
  if (!match) throw Object.assign(new Error("قيمة مالية غير صالحة."), { status: 400 });
  const cents = BigInt(match[2]) * MONEY_SCALE + BigInt((match[3] || "").padEnd(2, "0"));
  return match[1] ? -cents : cents;
}

function formatCents(cents) {
  return (cents / MONEY_SCALE).toString() + "." + String(cents % MONEY_SCALE).padStart(2, "0");
}

function validateOperationId(value) {
  const id = String(value || "").trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) {
    throw Object.assign(new Error("معرّف العملية غير صالح. يرجى إعادة المحاولة."), { status: 400 });
  }
  return id;
}

function tierFor(points) {
  if (points >= 1000) return "ذهبي";
  if (points >= 300) return "فضي";
  return "برونزي";
}

export async function createSaleInvoice(txRunner, {
  customerId,
  amountLyd,
  discountLyd = "0",
  voucherCode = "",
  multiplier = 1,
  paymentMethod = "CASH",
  note = "",
  operationId,
}) {
  let subtotal, discount, cleanOperationId, cleanVoucherCode, method, cleanNote, pointsMultiplier;
  try {
    subtotal = moneyToCents(amountLyd);
    discount = moneyToCents(discountLyd);
    cleanOperationId = validateOperationId(operationId);
    cleanVoucherCode = String(voucherCode || "").trim().toUpperCase() || null;
    method = String(paymentMethod || "CASH").trim().toUpperCase();
    pointsMultiplier = Number(multiplier) === 2 ? 2 : 1;
    cleanNote = String(note || "").trim();
    if (subtotal <= 0n || subtotal > MAX_MONEY_CENTS || discount < 0n || discount > subtotal) {
      throw new Error("invalid invoice amounts");
    }
    if (!["CASH", "CARD", "TRANSFER", "OTHER"].includes(method)) throw new Error("invalid payment method");
  } catch (error) {
    if (error.status) throw error;
    throw Object.assign(new Error("قيمة الفاتورة أو الخصم أو طريقة الدفع غير صالحة."), { status: 400 });
  }

  return txRunner(async (query) => {
    const locked = await query("SELECT * FROM customers WHERE id=$1 FOR UPDATE", [customerId]);
    if (!locked.rows.length) throw Object.assign(new Error("العميل غير موجود."), { status: 404 });

    const existingRows = await query(
      "SELECT * FROM sales_invoices WHERE operation_id=$1 FOR UPDATE",
      [cleanOperationId]
    );
    if (existingRows.rows.length) {
      const prior = existingRows.rows[0];
      if (Number(prior.customer_id) !== Number(customerId) ||
          moneyToCents(prior.subtotal_lyd) !== subtotal ||
          moneyToCents(prior.discount_lyd) !== discount ||
          String(prior.voucher_code || "") !== String(cleanVoucherCode || "") ||
          Number(prior.points_multiplier || 1) !== pointsMultiplier ||
          String(prior.payment_method) !== method) {
        throw Object.assign(new Error("معرّف العملية مستخدم بالفعل لفاتورة مختلفة."), { status: 409 });
      }
      const txRows = await query(
        "SELECT id,customer_id,tx_type,amount_lyd,points_delta,note,operation_id,invoice_id,created_at " +
        "FROM transactions WHERE operation_id=$1",
        [cleanOperationId]
      );
      const customerVouchers = await query(
        "SELECT id,voucher_code,face_value_lyd,remaining_value_lyd,status,issued_at " +
        "FROM vouchers WHERE customer_id=$1 ORDER BY issued_at DESC,id DESC",
        [customerId]
      );
      return {
        invoice: prior,
        transaction: txRows.rows[0] || null,
        customer: locked.rows[0],
        earnedPoints: Number(txRows.rows[0]?.points_delta || 0),
        voucherAppliedLyd: Number(prior.voucher_discount_lyd || 0),
        vouchers: customerVouchers.rows,
        duplicate: true,
      };
    }

    const afterDiscount = subtotal - discount;
    let voucher = null;
    let voucherApplied = 0n;
    if (cleanVoucherCode) {
      const voucherRows = await query(
        "SELECT * FROM vouchers WHERE voucher_code=$1 AND customer_id=$2 FOR UPDATE",
        [cleanVoucherCode, customerId]
      );
      if (!voucherRows.rows.length) {
        throw Object.assign(new Error("قسيمة المشتريات غير موجودة أو لا تخص هذا العميل."), { status: 404 });
      }
      voucher = voucherRows.rows[0];
      if (!["AVAILABLE", "PARTIALLY_USED"].includes(voucher.status) ||
          moneyToCents(voucher.remaining_value_lyd) <= 0n) {
        throw Object.assign(new Error("هذه القسيمة غير متاحة للاستخدام."), { status: 409 });
      }
      const remaining = moneyToCents(voucher.remaining_value_lyd);
      voucherApplied = remaining < afterDiscount ? remaining : afterDiscount;
    }

    const eligible = afterDiscount - voucherApplied;
    // Centralized earning calculation: complete 5 LYD units after eligible discounts only.
    const earnedPoints = calculateEarnedPoints(formatCents(eligible), null, pointsMultiplier);
    if (!Number.isSafeInteger(earnedPoints) || earnedPoints < 0) {
      throw Object.assign(new Error("النقاط المحسوبة خارج النطاق المسموح."), { status: 409 });
    }
    const nextPoints = Number(locked.rows[0].points || 0) + earnedPoints;
    if (!Number.isSafeInteger(nextPoints) || nextPoints > MAX_POINTS) {
      throw Object.assign(new Error("رصيد النقاط خارج النطاق المسموح."), { status: 409 });
    }

    const invoiceNumber = "ND-" + new Date().toISOString().slice(0,10).replace(/-/g,"") + "-" +
      cleanOperationId.replace(/-/g,"").slice(0,10).toUpperCase();
    const insertedInvoice = await query(
      "INSERT INTO sales_invoices (invoice_number,operation_id,customer_id,subtotal_lyd,discount_lyd," +
      "voucher_discount_lyd,voucher_code,points_multiplier,eligible_purchase_lyd,amount_due_lyd," +
      "amount_collected_lyd,payment_method,note,status) " +
      "VALUES ($1,$2,$3,$4::numeric,$5::numeric,$6::numeric,$7,$8,$9::numeric,$9::numeric,$9::numeric,$10,$11,'COMPLETED') " +
      "RETURNING *",
      [invoiceNumber,cleanOperationId,customerId,formatCents(subtotal),formatCents(discount),
       formatCents(voucherApplied),cleanVoucherCode,pointsMultiplier,formatCents(eligible),method,cleanNote]
    );
    const invoice = insertedInvoice.rows[0];

    const currentSpent = moneyToCents(locked.rows[0].total_spent_lyd || 0);
    const nextSpent = currentSpent + eligible;
    if (nextSpent < 0n || nextSpent > MAX_MONEY_CENTS) {
      throw Object.assign(new Error("إجمالي الإنفاق خارج النطاق المسموح."), { status: 409 });
    }
    const updatedCustomer = await query(
      "UPDATE customers SET points=$1,total_spent_lyd=$2::numeric,tier=$3 WHERE id=$4 RETURNING *",
      [nextPoints,formatCents(nextSpent),tierFor(nextPoints),customerId]
    );

    const insertedTx = await query(
      "INSERT INTO transactions (customer_id,tx_type,amount_lyd,points_delta,note,operation_id,invoice_id) " +
      "VALUES ($1,'EARN',$2::numeric,$3,$4,$5,$6) " +
      "RETURNING id,customer_id,tx_type,amount_lyd,points_delta,note,operation_id,invoice_id,created_at",
      [customerId,formatCents(eligible),earnedPoints,cleanNote || "شراء / فاتورة " + invoiceNumber,cleanOperationId,invoice.id]
    );

    if (eligible > 0n) {
      await query(
        "INSERT INTO invoice_payments (invoice_id,amount_lyd,payment_method,recorded_by) " +
        "VALUES ($1,$2::numeric,$3,'CASHIER')",
        [invoice.id,formatCents(eligible),method]
      );
    }

    if (voucher && voucherApplied > 0n) {
      const previous = moneyToCents(voucher.remaining_value_lyd);
      const remaining = previous - voucherApplied;
      const status = remaining === 0n ? "REDEEMED" : "PARTIALLY_USED";
      await query(
        "UPDATE vouchers SET remaining_value_lyd=$1::numeric,status=$2 WHERE id=$3",
        [formatCents(remaining),status,voucher.id]
      );
      await query(
        "INSERT INTO voucher_applications (voucher_id,invoice_id,amount_lyd,operation_id,created_by) " +
        "VALUES ($1,$2,$3::numeric,$4,'CASHIER')",
        [voucher.id,invoice.id,formatCents(voucherApplied),cleanOperationId]
      );
      await query(
        "INSERT INTO voucher_events (event_id,voucher_id,customer_id,event_type,amount_lyd," +
        "previous_balance_lyd,new_balance_lyd,invoice_id,operation_id,actor_role) " +
        "VALUES ($1,$2,$3,'APPLIED',$4::numeric,$5::numeric,$6::numeric,$7,$8,'CASHIER')",
        [crypto.randomUUID(),voucher.id,customerId,formatCents(voucherApplied),
         formatCents(previous),formatCents(remaining),invoice.id,cleanOperationId + ":APPLIED"]
      );
    }

    const customerVouchers = await query(
      "SELECT id,voucher_code,face_value_lyd,remaining_value_lyd,status,issued_at " +
      "FROM vouchers WHERE customer_id=$1 ORDER BY issued_at DESC,id DESC",
      [customerId]
    );

    return {
      invoice,
      transaction: insertedTx.rows[0],
      customer: updatedCustomer.rows[0],
      earnedPoints,
      voucherAppliedLyd: Number(voucherApplied) / 100,
      voucherRemainingLyd: voucher ? Number(moneyToCents(voucher.remaining_value_lyd) - voucherApplied) / 100 : 0,
      vouchers: customerVouchers.rows,
      duplicate: false,
    };
  });
}
