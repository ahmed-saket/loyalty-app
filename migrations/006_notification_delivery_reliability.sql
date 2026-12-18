-- Migration 006: reliable notification claiming and operational indexes.
-- Safe to apply repeatedly. This does not change customer balances or transaction history.
BEGIN;

ALTER TABLE notification_outbox
  ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ;

ALTER TABLE notification_campaigns
  ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS claim_token TEXT;

CREATE INDEX IF NOT EXISTS idx_notification_campaigns_claimed
  ON notification_campaigns(status,claimed_at,scheduled_at,id)
  WHERE status IN ('SCHEDULED','PROCESSING');

CREATE INDEX IF NOT EXISTS idx_notification_outbox_claimed
  ON notification_outbox(status,claimed_at)
  WHERE status='SENDING';

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_active_customer
  ON push_subscriptions(customer_id,id)
  WHERE status='ACTIVE';

CREATE INDEX IF NOT EXISTS idx_customer_notification_events_category_created
  ON customer_notification_events(category,created_at DESC,id DESC);

-- Recover rows left in the transient state by earlier development/test runs.
UPDATE notification_outbox
SET status='PENDING',claimed_at=NULL
WHERE status='SENDING' AND claimed_at IS NULL;

COMMIT;
