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


-- Safe to apply repeatedly. Does not delete or rewrite customer or transaction rows.
BEGIN;

ALTER TABLE customers ADD COLUMN IF NOT EXISTS last_visit_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS customer_devices (
  device_id TEXT PRIMARY KEY CHECK (device_id ~ '^[A-Za-z0-9_-]{20,100}$'),
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  notification_permission TEXT NOT NULL DEFAULT 'unknown'
    CHECK (notification_permission IN ('granted','denied','default','unsupported','unknown')),
  geolocation_permission TEXT NOT NULL DEFAULT 'unknown'
    CHECK (geolocation_permission IN ('granted','denied','prompt','unsupported','unknown')),
  geofence_initialized BOOLEAN NOT NULL DEFAULT FALSE,
  geofence_inside BOOLEAN,
  last_proximity_at TIMESTAMPTZ,
  last_visit_welcome_at TIMESTAMPTZ,
  last_geofence_event_at TIMESTAMPTZ,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customer_devices_customer ON customer_devices(customer_id);
CREATE INDEX IF NOT EXISTS idx_customer_devices_geo ON customer_devices(geolocation_permission, geofence_initialized);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id BIGSERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  device_id TEXT NOT NULL UNIQUE REFERENCES customer_devices(device_id) ON DELETE RESTRICT,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','EXPIRED','REVOKED','FAILED')),
  expiration_time TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_delivery_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  CHECK (endpoint LIKE 'https://%')
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_customer_status
  ON push_subscriptions(customer_id,status,id);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_expiration
  ON push_subscriptions(expiration_time) WHERE status='ACTIVE';

CREATE TABLE IF NOT EXISTS customer_visits (
  id BIGSERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  device_id TEXT REFERENCES customer_devices(device_id) ON DELETE SET NULL,
  visit_source TEXT NOT NULL CHECK (visit_source IN ('CASHIER','TRANSACTION')),
  related_transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  visited_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deduplication_key TEXT NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS idx_customer_visits_customer_visited
  ON customer_visits(customer_id,visited_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS idx_customer_visits_visited
  ON customer_visits(visited_at DESC);

CREATE TABLE IF NOT EXISTS notification_settings (
  id INTEGER PRIMARY KEY CHECK (id=1),
  business_time_zone TEXT NOT NULL DEFAULT 'Africa/Tripoli',
  shop_latitude DOUBLE PRECISION,
  shop_longitude DOUBLE PRECISION,
  nearby_radius_m INTEGER NOT NULL DEFAULT 500 CHECK (nearby_radius_m BETWEEN 25 AND 5000),
  location_accuracy_m INTEGER NOT NULL DEFAULT 150 CHECK (location_accuracy_m BETWEEN 25 AND 1000),
  nearby_cooldown_minutes INTEGER NOT NULL DEFAULT 720 CHECK (nearby_cooldown_minutes BETWEEN 15 AND 10080),
  visit_cooldown_minutes INTEGER NOT NULL DEFAULT 1440 CHECK (visit_cooldown_minutes BETWEEN 15 AND 10080),
  visit_dedupe_minutes INTEGER NOT NULL DEFAULT 30 CHECK (visit_dedupe_minutes BETWEEN 5 AND 240),
  inactivity_days INTEGER NOT NULL DEFAULT 30 CHECK (inactivity_days BETWEEN 7 AND 365),
  inactivity_followups JSONB NOT NULL DEFAULT '[60,90]'::jsonb,
  birthday_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  nearby_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  campaigns_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  loyalty_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  inactivity_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  visit_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  incentive_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  templates JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO notification_settings(id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS notification_campaigns (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  icon_url TEXT,
  click_url TEXT NOT NULL DEFAULT '/',
  audience JSONB NOT NULL DEFAULT '{}'::jsonb,
  scheduled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL DEFAULT 'SCHEDULED'
    CHECK (status IN ('SCHEDULED','PROCESSING','COMPLETED','CANCELLED','FAILED')),
  created_by TEXT NOT NULL DEFAULT 'MANAGER',
  last_customer_id INTEGER NOT NULL DEFAULT 0,
  recipient_count BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_notification_campaigns_due
  ON notification_campaigns(status,scheduled_at,id);

CREATE TABLE IF NOT EXISTS customer_notification_events (
  id BIGSERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  category TEXT NOT NULL CHECK (category IN ('BIRTHDAY','NEARBY','PROMOTION','LOYALTY','INACTIVITY','VISIT')),
  event_key TEXT NOT NULL UNIQUE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_customer_notification_events_customer
  ON customer_notification_events(customer_id,created_at DESC);

CREATE TABLE IF NOT EXISTS notification_outbox (
  id BIGSERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  subscription_id BIGINT NOT NULL REFERENCES push_subscriptions(id) ON DELETE RESTRICT,
  category TEXT NOT NULL CHECK (category IN ('BIRTHDAY','NEARBY','PROMOTION','LOYALTY','INACTIVITY','VISIT')),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  click_url TEXT NOT NULL DEFAULT '/',
  campaign_id BIGINT REFERENCES notification_campaigns(id) ON DELETE SET NULL,
  related_transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','SENDING','ACCEPTED','FAILED','CANCELLED')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_error_category TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at TIMESTAMPTZ,
  accepted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_notification_outbox_due
  ON notification_outbox(status,next_attempt_at,id);
CREATE INDEX IF NOT EXISTS idx_notification_outbox_customer
  ON notification_outbox(customer_id,created_at DESC);

CREATE TABLE IF NOT EXISTS notification_delivery_attempts (
  id BIGSERIAL PRIMARY KEY,
  outbox_id BIGINT NOT NULL REFERENCES notification_outbox(id) ON DELETE RESTRICT,
  subscription_id BIGINT NOT NULL REFERENCES push_subscriptions(id) ON DELETE RESTRICT,
  attempt_number INTEGER NOT NULL CHECK (attempt_number > 0),
  push_response_status INTEGER,
  error_category TEXT,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(outbox_id,attempt_number)
);
CREATE INDEX IF NOT EXISTS idx_notification_attempts_outbox
  ON notification_delivery_attempts(outbox_id,attempted_at DESC);

-- Existing customers: seed last_visit_at from actual visit history, then EARN activity only.
UPDATE customers c
SET last_visit_at = COALESCE(
  (SELECT MAX(v.visited_at) FROM customer_visits v WHERE v.customer_id=c.id),
  (SELECT MAX(t.created_at) FROM transactions t WHERE t.customer_id=c.id AND t.tx_type='EARN')
)
WHERE c.last_visit_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_customers_last_visit_at
  ON customers(last_visit_at,id) WHERE last_visit_at IS NOT NULL;



-- Migration 006: notification delivery claims and operational indexes.
ALTER TABLE notification_outbox ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ;
ALTER TABLE notification_campaigns ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS claim_token TEXT;
CREATE INDEX IF NOT EXISTS idx_notification_campaigns_claimed ON notification_campaigns(status,claimed_at,scheduled_at,id) WHERE status IN ('SCHEDULED','PROCESSING');
CREATE INDEX IF NOT EXISTS idx_notification_outbox_claimed ON notification_outbox(status,claimed_at) WHERE status='SENDING';
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_active_customer ON push_subscriptions(customer_id,id) WHERE status='ACTIVE';
CREATE INDEX IF NOT EXISTS idx_customer_notification_events_category_created ON customer_notification_events(category,created_at DESC,id DESC);
UPDATE notification_outbox SET status='PENDING',claimed_at=NULL WHERE status='SENDING' AND claimed_at IS NULL;

COMMIT;
