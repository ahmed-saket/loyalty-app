# Nafaes Al-Dar Loyalty App: Audit Report (14 December 2026)

Base commit: `a68cc63` (main). Branch: `audit/security-integrity-2026-12`. Line numbers refer to the base commit.

## 1. Executive summary

Money handling is mostly sound: row locks, one transaction per operation, unique operation IDs and refund constraints held under concurrent tests. Nine defect tests failed on the base commit and pass after the fixes. The most serious problem is **not fixed**, because fixing it changes how customers log in (finding O1).

Not covered: real Cloudflare or Neon environments, production data, real browsers or devices, camera scanning, PWA installation, load testing. This is not a statement that the system is secure or fully tested.

## 2. Architecture

| Path | Role |
|---|---|
| `src/index.js` | Worker router: pages, registration, login, cashier and admin APIs, transaction runner |
| `src/loyalty.js` | EARN, REDEEM, REFUND, money arithmetic, tiers |
| `src/auth.js` | PIN hashing, sessions, attempt limits, admin secret |
| `src/qr.js` | Phone normalisation, customer lookup, QR issuance, request limits |
| `src/manager.js` | Manager login, KPIs, customer list and profile, page |
| `src/ui/*` | Customer, registration, cashier pages, QR renderer, WhatsApp |
| `src/pwa.js`, `static/` | PWA shell, service worker, manifest, icons |
| `schema.sql`, `migrations/` | PostgreSQL schema and migrations 001 to 003 |
| `scripts/reconcile.js` | Read-only balance and ledger reconciliation |

Money flow: cashier page → `/api/staff/*` → session check → customer lookup → `BEGIN`, lock customer row, write balance and ledger, `COMMIT`.

## 3. Fixed defects (verified)

Each has a regression test in `test/api.integration.test.mjs`.

| ID | Severity | CIA | Location | Problem and business impact | Evidence on base | Correction |
|---|---|---|---|---|---|---|
| F1 | High | C, I | `index.js:115`, `auth.js:172` | Admin lockout was read-then-write, so parallel guesses bypassed it | 40 of 40 guesses evaluated | Attempt counted atomically before checking |
| F2 | High | C, I | `index.js:229` | Same flaw on the cashier PIN | 12 guesses evaluated (limit 5) | Same |
| F3 | High | I | `qr.js:191`, `index.js:655` onward | Earn, redeem and refund could pick a customer from part of a name | `query:"moh"` changed a balance | Changes require QR, phone or membership number. Name search still works for lookup |
| F4 | High | I, A | `index.js:391` | A partial name could regenerate or revoke a customer's QR | Returned 200 | Same rule for all actions except inspect |
| F5 | High | I | `loyalty.js:133` | A replayed EARN or REDEEM (after a network failure) returned a customer without name or QR, and looked like a new operation | Test failed | Full row returned, `duplicate:true`, cashier sees "already recorded" |
| F6 | Medium | A | `qr.js:209` | Registration limit bypassed by parallel requests | 40 of 40 accepted (limit 12) | Atomic single-statement limiter |
| F7 | Medium | C | `index.js:585` | Unlimited phone-number guessing on login | 30 misses, none throttled | 20 misses per IP per 10 min; successful logins are not counted |
| F8 | Low | C | `index.js:75` | No HSTS, Referrer-Policy, frame-ancestors or Permissions-Policy | Headers absent | Added. No `script-src` yet (pages use inline scripts) |

Also changed, without a dedicated test: 5 s lock and 15 s statement timeouts inside money transactions (`index.js:40`); removed an unreachable branch (`loyalty.js:176`).

## 4. Open findings (need your decision or further work)

| ID | Severity | Status | Finding | Recommendation |
|---|---|---|---|---|
| O1 | **Critical** | Verified by code | `/api/login` (`index.js:585`) and duplicate registration (`index.js:537`) return a customer's card to anyone who knows the phone number. Login also returns history. The QR shown can be presented at the till to redeem that customer's points | Without OTP: (a) a customer PIN for redemption, set in store, or (b) device tokens, with new devices approved by the cashier. F7 does **not** stop a targeted lookup |
| O2 | High | Verified by code | With PIN protection switched off, anyone on the internet can call earn, redeem and refund (`auth.js:238`) | Remove the off switch, or limit it to non-money actions |
| O3 | Medium | Verified by code | QR camera scanning uses only `BarcodeDetector` (`ui/staff.js:367`), unavailable on iOS Safari and Windows desktop browsers | Bundle a QR decoder library as a fallback. Test on your devices |
| O4 | Medium | Risk | Refund with no transaction number reverses the latest operation at execution time (`loyalty.js:281`), which may be newer than the one the cashier saw | Always send the displayed transaction number |
| O5 | Medium | Risk | No per-cashier identity; ledger does not record who acted | Cashier accounts (needs migration) |
| O6 | Medium | Risk | Attempt limits are per IP. Distributed guessing of a 4-digit PIN remains possible; a shop's shared IP can be locked out | Use 6 to 8 digit PINs; add Cloudflare rate-limiting rules |
| O7 | Low | Risk | Cashier sessions slide with no absolute maximum (`auth.js:293`) | Add a maximum lifetime |
| O8 | Low | Verified | Manager profile loads all transactions, unpaginated (`manager.js:106`); name search cannot use an index | Paginate; consider `pg_trgm` |
| O9 | Low | Verified | Manager sessions are not revoked when `ADMIN_SECRET` changes (30 min lifetime) | Clear `manager_sessions` on rotation |
| O10 | Low | Policy | PBKDF2 uses 100,000 iterations, below OWASP guidance; the Workers runtime caps it as far as I know | Longer PINs matter more |
| O11 | Info | Business rule | Tier follows current points, so redeeming can lower it (`loyalty.js:68`) | Confirm this is intended |
| O12 | Info | Gap | Manager page offers browser print only; no `.xlsx` export | Separate feature work |

## 5. Integrity and transactions

| Scenario | Result |
|---|---|
| Same earn sent 8 times at once | One row |
| Two redemptions competing for one balance | One succeeds (existing test) |
| Same refund sent 8 times at once | One refund, balance and spend return to zero |
| Refund after points were spent | Rejected, nothing written (existing test) |
| Response lost after commit | Replay is safe for earn and redeem (F5). Refund retry is rejected as already reversed |
| Session expires mid-operation | Rejected before any write (by code) |
| Database unreachable | Generic 500, no detail leaked |

No schema or migration changes. Run `npm run reconcile` against production (read-only) to check existing balances; I did not have access.

## 6. Authentication and authorization

Anonymous users cannot reach cashier APIs (with PIN on); a cashier cookie cannot reach manager or admin APIs. Cookies are HttpOnly, Secure, SameSite=Strict. Session tokens are random and stored hashed. SQL is parameterised; an injection string was treated as data. UI output is escaped or set with `textContent` (static review and existing tests). The service worker does not cache APIs or pages.

## 7. Dependencies (checked 14 Dec 2026, npm registry and `npm audit`)

| Package | Before | Now | Latest | Recommendation | Risk |
|---|---|---|---|---|---|
| `@neondatabase/serverless` | ^0.10.4 | unchanged | 1.2.2 | Upgrade separately | High if done blindly |
| `wrangler` (dev) | ^4.0.0, unlocked | ~4.171.0 (4.171.1) | 4.173.1 | Kept slightly behind latest | Low |
| `pg` (dev) | ^8.13.1 | resolves 8.23.1 | 8.23.1 | Retain | Low |

`npm audit`: 0 known vulnerabilities. Wrangler 4.170.0 and older pull a vulnerable `ws`.

Neon 1.x blocker, reproduced: `sql("...", [..])` in `manager.js` throws; those calls must become `sql.query(...)`, which 0.10.4 does not have. Change both together.

Compatibility date `2026-04-01` retained: nothing needs a newer one. PostgreSQL tested on 16 only; check your Neon project's version.

Browser support source: https://caniuse.com/mdn-api_barcodedetector

## 8. Duplicated or unused code (not removed)

QR issuance SQL appears in registration, admin and `ensureCustomerQr`. Phone normalisation is repeated in `ui/whatsapp.js`. Cashier and manager session handling are separate implementations. `index.js` mixes routing with business logic. An older integration test builds its own tables instead of using `schema.sql`.

## 9. Performance and availability

Not load tested. Money operations open a connection pool per request, which is simple and safe but adds latency. Single HTTP queries have no explicit timeout. No backup or restore procedure is documented in the repo: confirm your Neon restore window and rehearse a restore.

## 10. Tests

| Run | Result |
|---|---|
| Base commit, local PostgreSQL 16 | 28 of 28 pass |
| New API tests on base | 9 fail (defects), 4 pass (existing protections) |
| After fixes, clean `npm ci` | 43 of 43 pass, 0 skipped |
| `wrangler deploy --dry-run` | Builds |

The API tests run the real Worker against real PostgreSQL, with the Neon driver replaced by a `pg` adapter.

## 11. Priority order

1. O1, then O2.
2. Staging check of this branch on Cloudflare and Neon.
3. O3 on real devices, O4.
4. Neon driver upgrade, O5, O6.
