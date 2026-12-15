-- PostgreSQL / Neon schema for Nafaes Loyalty Worker

CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY,
  full_name TEXT NOT NULL,
  phone TEXT UNIQUE NOT NULL,
  email TEXT,
  date_of_birth TEXT,
  terms_accepted_at TIMESTAMPTZ,
  points INTEGER NOT NULL DEFAULT 0 CHECK (points >= 0),
  total_spent_lyd NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (total_spent_lyd >= 0),
  tier TEXT NOT NULL DEFAULT 'برونزي',
  qr_token TEXT UNIQUE,
  qr_status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (qr_status IN ('ACTIVE', 'REVOKED')),
  qr_created_at TIMESTAMPTZ,
  qr_revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS transactions (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  tx_type TEXT NOT NULL CONSTRAINT transactions_tx_type_check CHECK (tx_type IN ('EARN', 'REDEEM', 'REFUND')),
  amount_lyd NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (amount_lyd >= 0),
  points_delta INTEGER NOT NULL,
  note TEXT,
  reference_tx_id INTEGER REFERENCES transactions(id),
  operation_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT transactions_points_direction_check CHECK (
    (tx_type = 'EARN' AND amount_lyd > 0 AND points_delta > 0) OR
    (tx_type = 'REDEEM' AND points_delta < 0) OR
    (tx_type = 'REFUND' AND points_delta <> 0)
  ),
  CONSTRAINT transactions_refund_reference_check CHECK (
    (tx_type = 'REFUND' AND reference_tx_id IS NOT NULL) OR
    (tx_type <> 'REFUND' AND reference_tx_id IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_unique_reversal
  ON transactions (reference_tx_id)
  WHERE reference_tx_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_operation_id
  ON transactions (operation_id)
  WHERE operation_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_customer_id
  ON transactions (customer_id, id DESC);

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

CREATE TABLE IF NOT EXISTS customer_qr_history (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  qr_token TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS manager_sessions (
  token_hash TEXT PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_transactions_created_at
  ON transactions (created_at);

CREATE TABLE IF NOT EXISTS staff_security_config (
  id INTEGER PRIMARY KEY,
  pin_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  pin_hash TEXT,
  pin_salt TEXT,
  session_ttl_seconds INTEGER NOT NULL DEFAULT 900,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS staff_sessions (
  token_hash TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS staff_pin_attempts (
  ip_key TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS registration_rate_limits (
  ip_key TEXT PRIMARY KEY,
  window_count INTEGER NOT NULL DEFAULT 0,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  blocked_until TIMESTAMPTZ
);


-- Manager reporting indexes and explicit export audit trail.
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
