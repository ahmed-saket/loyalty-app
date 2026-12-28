-- Remove obsolete push-notification, campaigns, and visit/device tracking tables.
-- All row data is retained in the Neon backup branch created before this migration.
-- Drop the legacy tables together so their internal foreign keys are resolved without CASCADE.
DROP TABLE IF EXISTS
  public.notification_delivery_attempts,
  public.notification_outbox,
  public.push_subscriptions,
  public.customer_visits,
  public.customer_notification_events,
  public.notification_settings,
  public.notification_campaigns,
  public.customer_devices;
