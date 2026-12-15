-- Migration 004: read-only manager reporting support and audited CSV exports.
-- No customer, transaction, balance, refund, or session data is changed.
-- Safe to apply more than once.

BEGIN;

CREATE INDEX IF NOT EXISTS idx_customers_created_at_id
  ON customers (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_customers_total_spent_id
  ON customers (total_spent_lyd DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_customers_points_id
  ON customers (points DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_transactions_type_created_at_id
  ON transactions (tx_type, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_transactions_customer_created_at_id
  ON transactions (customer_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS manager_audit_events (
  id BIGSERIAL PRIMARY KEY,
  event_type TEXT NOT NULL CHECK (event_type IN ('CSV_EXPORT')),
  report_type TEXT NOT NULL CHECK (report_type IN ('customers','transactions','financial','loyalty','tiers')),
  filter_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  row_count INTEGER NOT NULL CHECK (row_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_manager_audit_events_created_at
  ON manager_audit_events (created_at DESC, id DESC);

COMMIT;
