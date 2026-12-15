# Manager reporting and dashboard

The Manager Dashboard now has five internal sections: Overview, Transactions, Customers, Integrity, and Reports. The existing shared PWA shell, Manager session cookie, and Worker/PostgreSQL architecture are retained.

## Database migration

For an existing database, apply `migrations/004_manager_reporting.sql` after migrations 001–003. The migration is transactional and repeatable. It adds reporting indexes and the `manager_audit_events` table; it does not update or delete customer, transaction, balance, refund, QR, staff-session, or Manager-session records.

For a new database, use the complete `schema.sql`.

Do not deploy the Worker changes to production until migration 004 has been applied to the corresponding database.

## Manager API

All endpoints below require an active Manager session. They are GET-only except the existing login and logout routes.

| Endpoint | Purpose |
|---|---|
| `GET /api/manager/overview?from=YYYY-MM-DD&to=YYYY-MM-DD` | Period KPIs and current business snapshots |
| `GET /api/manager/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD` | Daily purchase, refund, redemption, points, and registration series |
| `GET /api/manager/transactions` | Read-only filtered transaction ledger; `from` and `to` may be supplied independently or together |
| `GET /api/manager/customers` | Existing customer search, tier filter, sorting, and pagination |
| `GET /api/manager/customers/:id` | Customer profile, lifetime activity summary, and paginated history |
| `GET /api/manager/integrity` | Manager-triggered, read-only reconciliation report |
| `GET /api/manager/export/customers` | Customer registration report (selected date range and customer filters) |
| `GET /api/manager/export/transactions` | Filtered transaction report |
| `GET /api/manager/export/financial` | Period financial activity summary |
| `GET /api/manager/export/loyalty` | Period loyalty movement summary |
| `GET /api/manager/export/tiers` | Current all-time tier snapshot |

Report date filters use the configured `BUSINESS_TZ` (default `Africa/Tripoli`) and inclusive local calendar dates. Report ranges are limited to 366 days per request. Ledger exports and other row-based exports are limited to 5,000 rows; narrow filters and export in smaller date ranges where needed.

## KPI definitions

- Gross purchases are the sum of `EARN` amounts created within the selected period.
- Purchase refunds include only `REFUND` rows whose `reference_tx_id` points to an `EARN` row. Net purchases are gross purchases less these refunds.
- Gross redemption value is the sum of `REDEEM` amounts. Reversed redemption value includes only `REFUND` rows referencing a `REDEEM` row. Net redemption value is gross less reversed value.
- Earned points and redeemed points describe original `EARN` and `REDEEM` activity in the period. Earned points reversed and redemption points restored are separately disclosed. Net points movement is the signed sum of `points_delta` for all period transactions.
- Buyers are distinct customers with at least one `EARN` in the selected period. Repeat customers have at least two `EARN` transactions in that same period.
- New customers are registered during the selected period. Total customers, held points, average lifetime spending, and tier distribution are current all-time snapshots, not period totals.
- Purchase totals are activity values, not profit or accounting revenue.

## Integrity and privacy

The integrity endpoint runs only read queries. It compares stored points, spending, and tier against the transaction ledger; inspects transaction and refund references; and groups potential duplicate phone numbers using the existing phone normalization function. It never writes a correction. The timestamp in the dashboard is the completion time of the latest check run in that browser session; it is not stored as a historical audit of checks because the reconciliation itself is read-only.

CSV files use UTF-8 with BOM, quote and escape fields, and neutralize formula-like text values. Exports avoid email, date of birth, QR tokens, credentials, and phone numbers. Each successful export writes a minimal audit event with the report type, non-identifying filter summary, row count, and timestamp.

OTP remains removed from the active application. This work adds no OTP endpoint, setting, frontend step, schema dependency, or SMS integration.
