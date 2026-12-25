-- Migration 005: complete 2027 loyalty, voucher, customer PIN, invoice and audit model.
-- Additive only: preserves all existing customers, balances, transactions and historical audits.
BEGIN;

ALTER TABLE customers ADD COLUMN IF NOT EXISTS customer_pin_hash TEXT;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS customer_pin_salt TEXT;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS customer_pin_version TEXT;

CREATE TABLE IF NOT EXISTS customer_sessions (
  token_hash TEXT PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_customer_sessions_customer_expires
  ON customer_sessions(customer_id, expires_at);

CREATE TABLE IF NOT EXISTS customer_pin_attempts (
  attempt_key TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS customer_pin_enrollments (
  token_hash TEXT PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL DEFAULT 'CASHIER',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_customer_pin_enrollments_customer
  ON customer_pin_enrollments(customer_id, expires_at);

CREATE TABLE IF NOT EXISTS customer_pin_audit (
  id BIGSERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  action TEXT NOT NULL CHECK (action IN ('CREATED','FIRST_ENROLLMENT','RESET')),
  actor_role TEXT NOT NULL,
  actor_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_customer_pin_audit_customer
  ON customer_pin_audit(customer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS sales_invoices (
  id BIGSERIAL PRIMARY KEY,
  invoice_number TEXT NOT NULL UNIQUE,
  operation_id UUID NOT NULL UNIQUE,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  subtotal_lyd NUMERIC(14,2) NOT NULL CHECK (subtotal_lyd >= 0),
  discount_lyd NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (discount_lyd >= 0),
  voucher_discount_lyd NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (voucher_discount_lyd >= 0),
  voucher_code TEXT,
  points_multiplier SMALLINT NOT NULL DEFAULT 1 CHECK (points_multiplier IN (1,2)),
  eligible_purchase_lyd NUMERIC(14,2) NOT NULL CHECK (eligible_purchase_lyd >= 0),
  amount_due_lyd NUMERIC(14,2) NOT NULL CHECK (amount_due_lyd >= 0),
  amount_collected_lyd NUMERIC(14,2) NOT NULL CHECK (amount_collected_lyd >= 0),
  status TEXT NOT NULL DEFAULT 'COMPLETED'
    CHECK (status IN ('COMPLETED','VOID','REFUNDED')),
  payment_method TEXT NOT NULL DEFAULT 'CASH',
  note TEXT,
  created_by TEXT NOT NULL DEFAULT 'CASHIER',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (discount_lyd + voucher_discount_lyd <= subtotal_lyd),
  CHECK (eligible_purchase_lyd = subtotal_lyd - discount_lyd - voucher_discount_lyd),
  CHECK (amount_due_lyd = subtotal_lyd - discount_lyd - voucher_discount_lyd),
  CHECK (amount_collected_lyd = amount_due_lyd)
);
ALTER TABLE sales_invoices ADD COLUMN IF NOT EXISTS voucher_code TEXT;
ALTER TABLE sales_invoices ADD COLUMN IF NOT EXISTS points_multiplier SMALLINT NOT NULL DEFAULT 1 CHECK (points_multiplier IN (1,2));
CREATE INDEX IF NOT EXISTS idx_sales_invoices_created_at_id
  ON sales_invoices(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_sales_invoices_customer_created
  ON sales_invoices(customer_id, created_at DESC, id DESC);

ALTER TABLE transactions ADD COLUMN IF NOT EXISTS invoice_id BIGINT
  REFERENCES sales_invoices(id) ON DELETE RESTRICT;

ALTER TABLE transactions DROP CONSTRAINT IF EXISTS transactions_tx_type_check;
ALTER TABLE transactions ADD CONSTRAINT transactions_tx_type_check
  CHECK (tx_type IN ('EARN','REDEEM','BONUS','REFUND'));

ALTER TABLE transactions DROP CONSTRAINT IF EXISTS transactions_points_direction_check;
ALTER TABLE transactions ADD CONSTRAINT transactions_points_direction_check CHECK (
  (tx_type = 'EARN' AND amount_lyd >= 0 AND points_delta >= 0) OR
  (tx_type = 'REDEEM' AND amount_lyd > 0 AND points_delta < 0) OR
  (tx_type = 'BONUS' AND amount_lyd = 0 AND points_delta > 0) OR
  (tx_type = 'REFUND' AND amount_lyd >= 0)
);

CREATE TABLE IF NOT EXISTS invoice_payments (
  id BIGSERIAL PRIMARY KEY,
  invoice_id BIGINT NOT NULL REFERENCES sales_invoices(id) ON DELETE RESTRICT,
  amount_lyd NUMERIC(14,2) NOT NULL CHECK (amount_lyd >= 0),
  payment_method TEXT NOT NULL,
  payment_reference TEXT,
  recorded_by TEXT NOT NULL DEFAULT 'CASHIER',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_invoice_payments_invoice
  ON invoice_payments(invoice_id, created_at);

CREATE TABLE IF NOT EXISTS vouchers (
  id UUID PRIMARY KEY,
  voucher_code TEXT NOT NULL UNIQUE,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  source_transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE RESTRICT,
  issue_operation_id UUID NOT NULL,
  issue_ordinal INTEGER NOT NULL CHECK (issue_ordinal > 0),
  points_converted INTEGER NOT NULL CHECK (points_converted = 200),
  face_value_lyd NUMERIC(14,2) NOT NULL CHECK (face_value_lyd = 100),
  remaining_value_lyd NUMERIC(14,2) NOT NULL CHECK (remaining_value_lyd >= 0 AND remaining_value_lyd <= face_value_lyd),
  status TEXT NOT NULL DEFAULT 'AVAILABLE'
    CHECK (status IN ('AVAILABLE','PARTIALLY_USED','REDEEMED','CANCELLED')),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  issued_by TEXT NOT NULL DEFAULT 'CASHIER',
  UNIQUE(issue_operation_id, issue_ordinal)
);
CREATE INDEX IF NOT EXISTS idx_vouchers_customer_status
  ON vouchers(customer_id, status, issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_vouchers_issue_transaction
  ON vouchers(source_transaction_id);

CREATE TABLE IF NOT EXISTS voucher_events (
  id BIGSERIAL PRIMARY KEY,
  event_id UUID NOT NULL UNIQUE,
  voucher_id UUID NOT NULL REFERENCES vouchers(id) ON DELETE RESTRICT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL CHECK (event_type IN ('ISSUED','APPLIED','REFUNDED','CANCELLED')),
  amount_lyd NUMERIC(14,2) NOT NULL CHECK (amount_lyd >= 0),
  previous_balance_lyd NUMERIC(14,2) NOT NULL CHECK (previous_balance_lyd >= 0),
  new_balance_lyd NUMERIC(14,2) NOT NULL CHECK (new_balance_lyd >= 0),
  invoice_id BIGINT REFERENCES sales_invoices(id) ON DELETE RESTRICT,
  operation_id TEXT NOT NULL UNIQUE,
  actor_role TEXT NOT NULL,
  actor_ref TEXT,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE voucher_events ADD COLUMN IF NOT EXISTS reason TEXT;
CREATE INDEX IF NOT EXISTS idx_voucher_events_voucher_created
  ON voucher_events(voucher_id, created_at DESC);

CREATE TABLE IF NOT EXISTS voucher_applications (
  id BIGSERIAL PRIMARY KEY,
  voucher_id UUID NOT NULL REFERENCES vouchers(id) ON DELETE RESTRICT,
  invoice_id BIGINT NOT NULL REFERENCES sales_invoices(id) ON DELETE RESTRICT,
  amount_lyd NUMERIC(14,2) NOT NULL CHECK (amount_lyd > 0),
  refunded_lyd NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (refunded_lyd >= 0 AND refunded_lyd <= amount_lyd),
  operation_id UUID NOT NULL UNIQUE,
  created_by TEXT NOT NULL DEFAULT 'CASHIER',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(voucher_id, invoice_id)
);
CREATE INDEX IF NOT EXISTS idx_voucher_applications_invoice
  ON voucher_applications(invoice_id);

CREATE TABLE IF NOT EXISTS invoice_refunds (
  id BIGSERIAL PRIMARY KEY,
  invoice_id BIGINT NOT NULL REFERENCES sales_invoices(id) ON DELETE RESTRICT,
  refund_transaction_id INTEGER NOT NULL UNIQUE REFERENCES transactions(id) ON DELETE RESTRICT,
  operation_id UUID NOT NULL UNIQUE,
  collected_refunded_lyd NUMERIC(14,2) NOT NULL CHECK (collected_refunded_lyd >= 0),
  voucher_restored_lyd NUMERIC(14,2) NOT NULL CHECK (voucher_restored_lyd >= 0),
  created_by TEXT NOT NULL DEFAULT 'CASHIER',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE manager_audit_events ADD COLUMN IF NOT EXISTS export_format TEXT;
ALTER TABLE manager_audit_events ADD COLUMN IF NOT EXISTS actor_role TEXT NOT NULL DEFAULT 'MANAGER';
ALTER TABLE manager_audit_events DROP CONSTRAINT IF EXISTS manager_audit_events_event_type_check;
ALTER TABLE manager_audit_events ADD CONSTRAINT manager_audit_events_event_type_check
  CHECK (event_type IN ('CSV_EXPORT','REPORT_EXPORT','VOUCHER_CORRECTION'));
ALTER TABLE manager_audit_events DROP CONSTRAINT IF EXISTS manager_audit_events_report_type_check;
ALTER TABLE manager_audit_events ADD CONSTRAINT manager_audit_events_report_type_check
  CHECK (report_type IN ('customers','transactions','financial','loyalty','tiers','vouchers'));
ALTER TABLE manager_audit_events DROP CONSTRAINT IF EXISTS manager_audit_events_export_format_check;
ALTER TABLE manager_audit_events ADD CONSTRAINT manager_audit_events_export_format_check
  CHECK (export_format IS NULL OR export_format IN ('CSV','XLSX','PDF'));

COMMIT;
