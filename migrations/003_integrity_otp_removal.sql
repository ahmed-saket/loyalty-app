-- Migration 003: data integrity, transaction idempotency, monetary precision and OTP removal.
-- Review the read-only reconciliation report before applying this migration.
-- Existing customer and transaction rows are retained; no production database is modified here.

BEGIN;

DROP TABLE IF EXISTS phone_otp_challenges;

ALTER TABLE customers
  ALTER COLUMN total_spent_lyd TYPE NUMERIC(14,2)
  USING ROUND(total_spent_lyd::numeric, 2);

ALTER TABLE transactions
  ALTER COLUMN amount_lyd TYPE NUMERIC(14,2)
  USING ROUND(amount_lyd::numeric, 2);

ALTER TABLE transactions
  ADD COLUMN IF NOT EXISTS operation_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_operation_id
  ON transactions (operation_id)
  WHERE operation_id IS NOT NULL;

ALTER TABLE transactions
  DROP CONSTRAINT IF EXISTS transactions_customer_id_fkey;
ALTER TABLE transactions
  ADD CONSTRAINT transactions_customer_id_fkey
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT NOT VALID;
ALTER TABLE transactions
  VALIDATE CONSTRAINT transactions_customer_id_fkey;

ALTER TABLE customer_qr_history
  DROP CONSTRAINT IF EXISTS customer_qr_history_customer_id_fkey;
ALTER TABLE customer_qr_history
  ADD CONSTRAINT customer_qr_history_customer_id_fkey
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT NOT VALID;
ALTER TABLE customer_qr_history
  VALIDATE CONSTRAINT customer_qr_history_customer_id_fkey;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'customers_points_nonnegative_check') THEN
    ALTER TABLE customers ADD CONSTRAINT customers_points_nonnegative_check
      CHECK (points >= 0) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'customers_total_spent_nonnegative_check') THEN
    ALTER TABLE customers ADD CONSTRAINT customers_total_spent_nonnegative_check
      CHECK (total_spent_lyd >= 0) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'customers_qr_status_check') THEN
    ALTER TABLE customers ADD CONSTRAINT customers_qr_status_check
      CHECK (qr_status IN ('ACTIVE', 'REVOKED')) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transactions_amount_nonnegative_check') THEN
    ALTER TABLE transactions ADD CONSTRAINT transactions_amount_nonnegative_check
      CHECK (amount_lyd >= 0) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transactions_points_direction_check') THEN
    ALTER TABLE transactions ADD CONSTRAINT transactions_points_direction_check
      CHECK (
        (tx_type = 'EARN' AND points_delta > 0) OR
        (tx_type = 'REDEEM' AND points_delta < 0) OR
        (tx_type = 'REFUND' AND points_delta <> 0)
      ) NOT VALID;
  END IF;
END $$;

COMMIT;
