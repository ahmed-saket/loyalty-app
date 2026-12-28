# Implementation Report — Nafaes Al-Daar Architecture & Defect Remediation

**Branch:** `refactor/clean-arch-remediation-2026-12-26`  
**Base commit:** `cd42c70` (`main`)

## Executive Summary

| Check | Status | Evidence |
|---|---|---|
| Domain independence | PASS | Verified by `test/clean-architecture.test.mjs` (zero external/infra imports in `src/domain/`). |
| Application dependency direction | PASS | Verified by `test/clean-architecture.test.mjs` (zero SQL, Neon, HTTP, or Cloudflare imports in `src/application/`). |
| Infrastructure separation | PASS | SQL and transactional pool logic isolated in `src/infrastructure/persistence/neon/*`; crypto/sessions in `src/infrastructure/security/*`. |
| Presentation separation | PASS | Routes, validators, controllers, and response helpers live in `src/presentation/http/*` and delegate to use cases. |
| Composition root | PASS | `src/index.js` is ~63 lines and wires dependencies via `src/bootstrap/container.js`. |
| Tier calculations | PASS | Single canonical policy in `src/domain/policies/tier-policy.js`; tested in `test/tier-policy.test.mjs`. |
| Manager reporting | PASS | Fixed `purchase_refunds` vs `eligible_purchase_refunds` chart/test mismatch; normalized all reporting endpoints against `undefined`/`NaN`; updated XLSX numeric/money header classification; verified overview/analytics/CSV/XLSX/PDF consistency and `REPORT_EXPORT` audit rows against PostgreSQL 16. |
| Financial & database integrity | PASS | All PostgreSQL 16 integration tests, locking/idempotency tests, migration tests, and `schema.sql` verification pass. |
| API & APK/PWA compatibility | PASS | All API integration, UI module, PWA shell/manifest/service worker, QR, and Android native app tests pass. |
| Cloudflare scheduled trigger (repo) | PASS | `wrangler.jsonc` explicitly sets `triggers.crons: []`; no `scheduled()` handler exists. |
| Cloudflare scheduled trigger (live Worker) | BLOCKED | Live Worker still has `*/5 * * * *`; API write was denied because this connection lacks Workers Scripts Write/Admin/Editor scope. Remove after reconnecting with that scope. |
| Obsolete VAPID secrets (repo & GitHub Actions) | PASS | Zero references to `VAPID_PRIVATE_KEY` / `VAPID_PUBLIC_KEY` in repo source, `wrangler.jsonc`, `.github/workflows/`, or GitHub repository secrets/vars. |
| Obsolete VAPID secrets (live Worker) | BLOCKED | `VAPID_PRIVATE_KEY` and `VAPID_PUBLIC_KEY` remain attached; deletion API requires Workers Scripts Write/Admin/Editor scope. |
| Neon production schema inspection | PASS | Read-only dependency checks completed on production; migration `006_decommission_legacy_notifications.sql` was tested on a temporary Neon branch, applied to production, and all eight relations verified absent. Backup branch retained. |

## Legacy Notification Decommission (2026-12-28)

- Created Neon backup branch `backup/pre-notification-decommission-2026-12-28` before schema removal. The branch contains all eight legacy relations and the one existing `notification_settings` row; seven other legacy tables were empty. The backup branch is not protected because branch protection is unavailable on the current Neon plan. Keep it until the post-release verification and retention decision.
- Added `migrations/006_decommission_legacy_notifications.sql`; it drops `notification_delivery_attempts`, `notification_outbox`, `push_subscriptions`, `customer_visits`, `customer_notification_events`, `notification_settings`, `notification_campaigns`, and `customer_devices` without `CASCADE`.
- Verified no application-code references, view/function/RLS-policy/trigger/publication dependencies, and no inbound foreign keys from active tables. The legacy tables reference core customers/transactions only; their foreign-key relationships are internal to the drop set or outward to core tables.
- Applied the migration to Neon `production`; `to_regclass` returned `NULL` for all eight legacy relations. Canonical `schema.sql` did not contain these relations before or after the change.
- Set `triggers.crons: []` in `wrangler.jsonc`. The deployed Worker still reports a `*/5 * * * *` trigger. Cloudflare API removal was denied for missing Workers Scripts Write/Admin/Editor scope; it remains an operator action.
- Live Worker still has the two unused VAPID secret names. This connection lacks the same Worker Scripts Write/Admin/Editor scope, so those secrets remain until removed after reconnection.

## Separate Secret Audit Finding (Non-Notification)

- `CUSTOMER_SESSION_SECRET`: Not referenced anywhere in active Worker code, `wrangler.jsonc`, or `.github/workflows/` (`customer_sessions` stores hashed opaque random tokens in PostgreSQL). Per instructions, it was **not** removed and is reported separately for operator review.
- `INITIAL_STAFF_PIN`: Referenced optionally in `src/auth.js` for first-time PIN bootstrapping only.
- `ADMIN_SECRET`, `DATABASE_URL`, `BUSINESS_TZ`: Actively used.

## Remaining Operator Actions (Require Cloudflare / Neon Credentials)

1. Reconnect Cloudflare with Workers Scripts Write/Admin/Editor permission and remove the deployed `*/5 * * * *` schedule from `nafaes-aldaar` (the repository config now declares `triggers.crons: []`). Verify the live schedule list is empty.
2. Remove the unused deployed `VAPID_PRIVATE_KEY` and `VAPID_PUBLIC_KEY` secrets. Each deletion creates a Worker version; validate login, customer session, cashier flows, manager dashboard, and APK/PWA entry points afterward.
3. Keep the Neon backup branch until post-release checks and restore planning are complete. Do not drop it as part of this change.
4. Run read-only reconciliation against production Neon after deployment:
   ```bash
   DATABASE_URL="<neon-url>" npm run reconcile
   ```

## Limitations & Follow-Up Opportunities

- Existing `src/manager.js` still retains SQL query definitions inline for its read-only reporting, integrity, and export endpoints (outside the 8 core refactored use cases). Moving those SQL statements into a dedicated `report-repository.js` can be done cleanly in a follow-up PR without changing any API contract.
- `src/index.js` constructs a lightweight container per request, preserving existing Cloudflare Worker isolation and short-lived pool transaction ownership.
- Live Cloudflare deployment, live Worker secret inspection, and Neon production read-only inspection were unavailable in this environment due to missing Cloudflare/Neon credentials.
