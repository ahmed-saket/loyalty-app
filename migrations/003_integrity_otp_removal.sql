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

DO $do$$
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
        (tx_type = 'EARN' AND amount_lyd > 0 AND points_delta > 0) OR
        (tx_type = 'REDEEM' AND points_delta < 0) OR
        (tx_type = 'REFUND' AND points_delta <> 0)
      ) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transactions_refund_reference_check') THEN
    ALTER TABLE transactions ADD CONSTRAINT transactions_refund_reference_check
      CHECK (
        (tx_type = 'REFUND' AND reference_tx_id IS NOT NULL) OR
        (tx_type <> 'REFUND' AND reference_tx_id IS NULL)
      ) NOT VALID;
  END IF;
END;
$do$;

CREATE OR REPLACE FUNCTION validate_loyalty_refund_reference()
RETURNS trigger
LANGUAGE plpgsql
AS $fn$
DECLARE
  original RECORD;
BEGIN
  IF NEW.tx_type = 'REFUND' THEN
    IF NEW.reference_tx_id IS NULL THEN
      RAISE EXCEPTION 'A REFUND must reference an original transaction'
        USING ERRCODE = '23514';
    END IF;

    SELECT id, customer_id, tx_type, amount_lyd, points_delta
      INTO original
      FROM transactions
      WHERE id = NEW.reference_tx_id
      FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Referenced original transaction does not exist'
        USING ERRCODE = '23514';
    END IF;
    IF original.customer_id <> NEW.customer_id
       OR original.tx_type NOT IN ('EARN', 'REDEEM')
       OR NEW.amount_lyd <> original.amount_lyd
       OR NEW.points_delta <> -original.points_delta THEN
      RAISE EXCEPTION 'REFUND does not exactly reverse an eligible transaction for the same customer'
        USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.reference_tx_id IS NOT NULL THEN
    RAISE EXCEPTION 'Only REFUND transactions may reference another transaction'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS trg_validate_loyalty_refund_reference ON transactions;
CREATE TRIGGER trg_validate_loyalty_refund_reference
BEFORE INSERT OR UPDATE OF customer_id, tx_type, amount_lyd, points_delta, reference_tx_id
ON transactions
FOR EACH ROW
EXECUTE FUNCTION validate_loyalty_refund_reference();

COMMIT;
