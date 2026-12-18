# Automatic customer engagement

This feature adds customer web-push notifications, registration-time permission prompts, foreground geolocation proximity checks, inactivity reminders, cashier-visit messages, loyalty transaction messages, and manager-created campaigns.

## Runtime behavior

- The customer registration button starts the browser notification and geolocation permission requests. A denied, unsupported, or timed-out permission never prevents membership creation.
- A signed HttpOnly customer-session cookie binds a device to the customer record. The browser does not send a customer ID to engagement APIs.
- Customer login requires a device ID already enrolled to that customer. Phone number alone never returns card data or transaction history.
- A new device displays its random device ID in the customer page. A cashier must first identify the customer by their membership QR, visually verify the membership, and approve the device from the authenticated cashier screen. The new device can then log in with the customer's phone number. A device already assigned to another customer cannot be transferred by this flow.
- Duplicate self-registration never returns or regenerates an existing customer's card or QR. The customer is directed to sign in from an enrolled device or request cashier-assisted pairing.
- Push subscriptions are stored per device. A registered device can refresh or revoke its own subscription. Phone-only recovery cannot take over another customer's push notifications.
- The service worker remains the existing /sw.js. Push payloads contain only a short message, category, and same-origin destination; no customer name, phone number, balance, or location is included.
- The geofence check stores only the derived inside/outside state and timestamps. Raw latitude/longitude samples are evaluated in the Worker and are not written to PostgreSQL.
- Location monitoring runs only while the customer PWA/page is visible and active, and pauses when hidden. Normal PWAs cannot guarantee continuous background GPS tracking; nearby alerts can therefore be delayed or unavailable while the app is closed, suspended, or the OS throttles it.
- Cashier identification records a visit and can trigger a cooldown-limited welcome notification when GPS is unavailable.
- Loyalty notifications are enqueued after the loyalty transaction function commits. Notification delivery failures do not roll back a completed points or money transaction.
- Birthday and inactivity events are idempotent. Inactivity uses last_visit_at, which is seeded from prior visit history or prior EARN activity during migration and updated by cashier identification. A subsequent visit starts a new inactivity episode.
- The manager configures one inactivity threshold: 30, 45, 60, or 90 days. Category toggles are centrally controlled by the manager; customers are not asked to select notification categories.
- A scheduled Worker processes due birthdays, inactivity episodes, campaign batches, subscription expiry, and the delivery outbox every five minutes. Delivery uses bounded batches, stale-claim recovery, retry backoff, and per-attempt records.
- Campaign and delivery SQL explicitly casts PostgreSQL `BIGSERIAL` IDs to `bigint`. The Worker records the exact scheduler stage when a cron task fails, so a later database/type error can be located without guessing.

A push service accepting a request means it accepted the message for delivery; it does not prove that the operating system displayed it or that the customer read it.

## Database rollout

Apply the migrations in order to the same Neon database used by the Worker:

1. migrations/005_customer_engagement.sql
2. migrations/006_notification_delivery_reliability.sql

Migration 005 creates the engagement tables and seeds historical last_visit_at values. Migration 006 adds recoverable outbox/campaign claims and supporting indexes. Both are safe to re-run. Review your existing migration history first; do not replay migration 005 if your production database already has these objects.

schema.sql includes the baseline schema plus the engagement changes for fresh test schemas. Existing transaction/customer rows are not rewritten except for the one-time last_visit_at backfill.

## Required Worker configuration

The wrangler.jsonc configuration schedules the Worker every five minutes. Before enabling a production deployment, set the following Worker secrets:

    openssl rand -base64 48
    npx wrangler secret put CUSTOMER_SESSION_SECRET

Generate one VAPID key pair locally and store the two values as Worker secrets. Keep the private key out of source control and do not regenerate the pair after customers have subscribed:

    node --input-type=module -e 'import * as WebPush from "@portable/web-push"; console.log(await WebPush.generateVapidKeys())'
    npx wrangler secret put VAPID_PUBLIC_KEY
    npx wrangler secret put VAPID_PRIVATE_KEY

Before a production deployment, replace the empty top-level `vars.VAPID_SUBJECT` value in `wrangler.jsonc` with a real, monitored `mailto:` address or HTTPS contact URL. Do not use the Worker URL as an email address. Keep `wrangler.jsonc` as the source of truth: Wrangler removes dashboard-only variables on deployment by default, so changing the dashboard value alone is not durable. The Preview placeholder remains invalid by design. Campaigns and automatic events can still be queued while the subject is empty or invalid, but sending remains paused until both VAPID key secrets and a valid contact URI are present.

After `VAPID_SUBJECT` is corrected, customers who previously granted notification permission do not need another browser permission prompt. Their already-opened/returning PWA calls the subscription sync routine and registers or refreshes its push subscription. Customers who denied permission must change that in browser settings themselves; the app does not prompt again after registration.

CUSTOMER_SESSION_SECRET must be a high-entropy value of at least 32 characters. The same secret must be configured in every environment serving the customer PWA. Never copy production secrets into tests or commit them.

## Manager setup

Open /manager, sign in, and select **التفاعل والإشعارات**.

1. Set the business timezone.
2. Set both shop coordinates together to enable proximity alerts.
3. Choose the proximity radius, accepted GPS accuracy, and cooldowns.
4. Choose the inactivity threshold (30/45/60/90 days) and category switches.
5. Create and schedule campaigns. Campaign destinations are restricted to same-origin paths; scheduled or processing campaigns can be cancelled.

The manager panel displays active subscriptions and pending/accepted/failed outbox counts. “Accepted” refers to the push service response, not confirmed device display.

## Validation

The automated tests cover session signatures and expiry, device identifiers, geofence distance calculations, settings validation, safe campaign destinations, registration permission behavior, service-worker push handlers, and authenticated manager/customer engagement APIs. PostgreSQL integration tests run when TEST_DATABASE_URL is provided. Use Node.js 24 or later for local tests with the selected Web Push package; Cloudflare Workers use the Workers runtime.

Before production rollout, run the full CI suite and perform a controlled staging test using test customers and test subscriptions. Verify database migrations, Worker secrets, scheduled trigger execution, browser permission behavior, campaign cancellation, retry handling, and subscription expiry. Do not use real customer subscriptions or send production campaigns as part of development testing.

## Important limitation and privacy note

Geolocation is only sampled while the customer app is active. It is not a reliable background tracking mechanism. Use cashier visits as the fallback source for visit recency. Explain proximity use in the registration privacy notice and retain a clear route for customers to withdraw browser notification/location permission through their device or browser settings.
