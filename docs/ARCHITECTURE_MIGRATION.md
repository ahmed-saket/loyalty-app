# Architecture Migration Notes

This document records the staged incremental migration performed from commit `cd42c70` on branch `refactor/clean-arch-remediation-2026-12-26`.

## Incremental Stages Completed

1. **Baseline & Safety (Step 0)**
   - Captured exact CI-matching baseline on PostgreSQL 16 Docker container: `97` tests, `90` passing, `7` failing.
   - Mapped module dependencies across `src/`, `schema.sql`, `migrations/`, `wrangler.jsonc`, and `.github/workflows/`.
2. **Manager Reporting Defect Fix (Step 1)**
   - Fixed the API/UI mismatch where analytics returned `eligible_purchase_refunds` while `src/manager-page.js` charted `purchase_refunds`.
   - Added canonical response normalization (`normalizeOverviewReport`, `normalizeAnalyticsReportRow`, `safeReportValue`) so `undefined` and `NaN` cannot enter KPIs, charts, or exports.
   - Aligned `src/export-formats.js` numeric/money XLSX header sets with the current Arabic export headers produced by `src/manager.js`.
   - Aligned ledger total refund filtering (`AND t.amount_lyd>0`) with overview and analytics queries.
3. **Single Source of Truth for Tier Rules (Step 2)**
   - Created `src/domain/policies/tier-policy.js` (pure JS, Bronze=0, Silver=300, Gold=1,000).
   - Removed duplicate `tierFor()` in `src/sales.js` and duplicate `computeTier()` body in `src/loyalty.js`.
   - Updated `src/qr.js`, `src/index.js` registration SQL, `src/manager.js` SQL expressions and validation set, `src/manager-page.js` filter/chart labels, and `src/ui/customer.js` progress display to consume the canonical policy.
4. **Clean Architecture Layering (Steps 3–4)**
   - Added pure Domain layer (`errors`, `value-objects`, `policies`, `entities`).
   - Added Application layer (`ports`, `use-cases` for registration, login, earn, redeem, refund, sale invoice, voucher management, and manager reporting).
   - Added Infrastructure layer (`persistence/neon/*`, `security/*`, `cloudflare/worker-adapters.js`).
   - Added Presentation layer (`http/responses`, `http/validators`, `http/controllers`, `http/routes`, `ui/index.js`).
   - Added composition root (`src/bootstrap/container.js`) and reduced `src/index.js` to a compact dispatcher (~63 lines).
   - Preserved `src/loyalty.js` and `src/sales.js` as thin compatibility facades delegating into the Clean Architecture layers.
5. **Test Suite Alignment (Step 7)**
   - Updated outdated whitespace-sensitive SQL mocks in `test/integrity.test.mjs` and `test/system.test.mjs`.
   - Aligned inline voucher test schema columns (`issued_by`, `invoice_id`, `created_at`) in `test/postgres.integration.test.mjs` with canonical `schema.sql`.
   - Updated `test/manager-page.test.mjs` to assert canonical `eligible_purchase_refunds` chart usage instead of checking rendered HTML for server-side audit event name `REPORT_EXPORT`.
   - Updated `test/pwa.test.mjs` to distinguish navigation links from `tel:` store contact links.
   - Added `test/tier-policy.test.mjs` and `test/clean-architecture.test.mjs`.

## Compatibility Strategy

- No production database schema changes or historical data mutations were made.
- All public HTTP routes, cookie names, status codes, Arabic UI texts, QR tokens, PWA manifests/service worker, and APK update endpoints are preserved.
- Existing `src/ui/*`, `src/auth.js`, `src/customer-security.js`, `src/qr.js`, and `src/manager.js` remain operational to avoid unnecessary rewrite risk.
