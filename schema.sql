-- PostgreSQL / Neon schema for Nafaes Loyalty Worker

CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY,
  full_name TEXT NOT NULL,
  phone TEXT UNIQUE NOT NULL,
  email TEXT,
  date_of_birth TEXT,
  terms_accepted_at TIMESTAMPTZ,
  points INTEGER NOT NULL DEFAULT 0,
  total_spent_lyd DOUBLE PRECISION NOT NULL DEFAULT 0,
  tier TEXT NOT NULL DEFAULT 'برونزي',
  qr_token TEXT UNIQUE,
  qr_status TEXT NOT NULL DEFAULT 'ACTIVE',
  qr_created_at TIMESTAMPTZ,
  qr_revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS transactions (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  tx_type TEXT NOT NULL CONSTRAINT transactions_tx_type_check CHECK (tx_type IN ('EARN', 'REDEEM', 'REFUND')),
  amount_lyd DOUBLE PRECISION NOT NULL DEFAULT 0,
  points_delta INTEGER NOT NULL,
  note TEXT,
  reference_tx_id INTEGER REFERENCES transactions(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_unique_reversal
  ON transactions (reference_tx_id)
  WHERE reference_tx_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_customer_id
  ON transactions (customer_id, id DESC);

CREATE TABLE IF NOT EXISTS customer_qr_history (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  qr_token TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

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

CREATE TABLE IF NOT EXISTS phone_otp_challenges (
  phone TEXT PRIMARY KEY,
  otp_code TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  attempts INTEGER NOT NULL DEFAULT 0
);
