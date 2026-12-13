-- Migration 001: Allow 'REFUND' transaction type in transactions_tx_type_check
-- Safe & idempotent: preserves all existing transaction records.

BEGIN;

ALTER TABLE transactions
  ADD COLUMN IF NOT EXISTS reference_tx_id INTEGER REFERENCES transactions(id);

ALTER TABLE transactions
  DROP CONSTRAINT IF EXISTS transactions_tx_type_check;

ALTER TABLE transactions
  ADD CONSTRAINT transactions_tx_type_check
  CHECK (tx_type IN ('EARN', 'REDEEM', 'REFUND'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_unique_reversal
  ON transactions (reference_tx_id)
  WHERE reference_tx_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_customer_id
  ON transactions (customer_id, id DESC);

COMMIT;
