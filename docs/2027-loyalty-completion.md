# 2027 Loyalty Requirements — Implementation and Release Notes

## Business rules

### Earning
- New eligible sales award one point per complete 5.00 LYD of eligible purchase value after direct discounts and voucher applications.
- Fractional blocks are discarded per invoice. For example, 9.99 LYD earns one point; a second invoice does not inherit the 4.99 LYD remainder.
- The existing double-points multiplier doubles the number of complete 5-LYD blocks.
- The calculation is centralized in `src/loyalty.js` and reused by the invoice service.
- Existing customer point balances and historical EARN transactions are not recalculated.

### Shopping vouchers
- Exactly 200 points are converted for each voucher.
- Each voucher is a non-cash shopping discount with 100.00 LYD face value.
- Conversion accepts only complete 200-point blocks and preserves remaining points.
- Vouchers have a unique ID and code, owner, face value, remaining value, issue transaction, issuing operation, status and event history.
- Vouchers have no expiry date in this implementation.
- A cashier applies one voucher code to an invoice operation. Use can be partial; remaining value stays on that voucher.
- The applied voucher amount cannot exceed the invoice amount remaining after direct discounts.
- The voucher discount reduces the amount collected from the customer; it is not additional revenue.
- A completed invoice refund restores the amount of voucher value applied to that invoice. Refunding an unused voucher issuance cancels the voucher and reverses the points. A consumed voucher cannot be cancelled by pretending its value is unused.
- All point, invoice, voucher and event updates occur through the transaction runner, with idempotency keys and row locks.

### January 2027 gift
- A genuinely new customer registration from 2027-01-01 through 2027-01-31, using the Africa/Tripoli business date, receives 25 BONUS points.
- The bonus is a separate ledger transaction, is included in available points, and is excluded from eligible purchase value.
- Existing accounts, duplicate registration requests and registrations outside that period do not receive the gift.

## Customer PIN and access control
- New registration requires a six-digit numeric PIN and confirmation.
- Hashing uses PBKDF2-SHA256 with a unique 16-byte random salt and 100,000 iterations. The stored version is `PBKDF2-SHA256-100000-v1`; plaintext PINs and hashes are not returned.
- Customer sessions use a random 192-bit token, store only its SHA-256 hash, and are issued in HttpOnly, SameSite=Strict cookies (Secure on HTTPS).
- Failed login attempts are rate limited and temporarily locked after five failures.
- Existing customers without a PIN can obtain a one-time, 15-minute enrollment/reset code from an authenticated cashier. The code is stored hashed, bound to the customer and consumed once.
- SMS and OTP sign-in are not used.

## Invoice and reporting definitions

### Eligible Purchase Value
The amount that receives loyalty points: invoice subtotal less direct discounts and voucher value applied, net of eligible purchase refunds. Registration bonuses and voucher issuance are excluded.

### Actual Net Sales
The total amount collected on completed invoice records, less collected amounts refunded. VOID invoices are excluded. Vouchers reduce the paid amount and are not treated as cash revenue.

**Legacy limitation:** historical EARN ledger rows created before invoice-level paid-amount capture have no reliable payment-method or amount-collected data. They remain visible in eligible purchase reporting and customer history, but are not converted into invented actual net sales. The manager interface explicitly explains that actual net sales covers invoice records only.

## Audit and manager features
- Every successful CSV, XLSX and PDF export inserts one `REPORT_EXPORT` audit event with `export_format` set to CSV, XLSX or PDF.
- Historical `CSV_EXPORT` audit rows remain intact.
- Manager voucher management includes date/status/search filters, lifecycle totals, outstanding value, event history and reason-required cancellation of remaining voucher value. It does not permit silent balance edits.
- Each exported format includes the canonical store identity/contact columns.

## Store identity
- Phone: 0915951442
- Address: سيتي مول -الدريبي
- Customer registration, customer card, cashier, manager header and report exports use the centralized values in `src/store.js` or the same values in the export pipeline.

## Android and PWA
- Existing Android legacy and adaptive icon assets were inspected. They use the existing Nafaes Al-Daar logo, transparent foreground artwork and a dark brand background (`#251A12`); no white tile is baked into the source JPEG.
- PWA icons are configured as any/maskable with the dark brand artwork.
- Android report transfer streams bounded chunks to the native bridge and saves PDF/XLSX to Downloads using scoped storage on modern Android. After save, the app offers Open and Share actions with the saved URI, MIME type and read-grant flags.
- Automated tests validate bridge implementation and PDF/XLSX generation. A physical-device/emulator verification of the saved files and installed launcher appearance remains required; a successful APK build alone is not that verification.

## Database migration and data protection
- Apply `migrations/005_full_loyalty_requirements.sql` to an isolated Neon branch first.
- The migration is additive: it does not truncate or reseed customers, points, QR identities or transaction history. It adds customer credential/session structures, invoices/payments, vouchers/events/applications/refunds and audit metadata.
- Historical point balances and transaction meanings are not rewritten.
- Never apply this migration to production until the isolated branch tests and release review pass.

## Verification

Run:
- `npm test`
- PostgreSQL integration tests with `TEST_DATABASE_URL` configured.
- Android debug APK build and signature/artifact workflow.
- Review report exports in desktop browser, mobile browser and a real APK/device.

Release checklist:
1. Confirm the Neon project is accessible and create an isolated branch.
2. Apply migration 005 to that branch; run schema, API, voucher-concurrency, refund, PIN and reporting tests.
3. Verify customer PIN enrollment and login for a new account and an existing PIN-less account.
4. Verify 199/200/400/450-point redemption cases and partial voucher use/refund.
5. Open generated PDF and XLSX files from Downloads on Android and check Arabic RTL layout.
6. Inspect the installed launcher icon on the actual Android launcher.
7. Merge/deploy only after approval; this feature PR does not perform a production deployment.
