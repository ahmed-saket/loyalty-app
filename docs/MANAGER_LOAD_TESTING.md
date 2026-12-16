# Manager dashboard load testing

The manager load test is part of `npm test` and runs in CI against the workflow's disposable PostgreSQL service.

## Test dataset

`test/manager.load.test.mjs` creates a random, isolated PostgreSQL schema from the canonical `schema.sql`, then inserts:

- 10,000 synthetic customers with varied registration dates, balances, spending, and loyalty tiers.
- 100,000 valid ledger rows: eight purchases, one redemption, and one refund/reversal per customer.
- Purchase refunds and redemption reversals are mixed; the schema's refund trigger validates the test records.
- Dates are spread across a rolling 30-day window so overview and daily analytics are exercised.

The test verifies overview totals, daily analytics, first and last customer pages, first and last transaction pages, customer transaction history, and the complete read-only integrity scan. It also checks that page responses stay bounded, records API timings and response sizes, reports the Node test process heap change, and prints PostgreSQL execution plans for deep customer and ledger queries.

## Run locally

Use a dedicated disposable PostgreSQL database. Do not point `TEST_DATABASE_URL` at the live shop database.

```bash
npm ci
TEST_DATABASE_URL="postgresql://postgres:postgres@localhost:5432/loyalty_test" npm test
```

The test user needs permission to create and drop schemas. The test creates a uniquely named schema and drops it in a `finally` block; it does not insert, update, or delete rows in the database's `public` schema.

The GitHub Actions workflow starts PostgreSQL 16, supplies `TEST_DATABASE_URL`, and runs the full suite on pushes and pull requests targeting `main`.

## Reading the output

Each endpoint reports elapsed time and response-body bytes. The test fails if an endpoint exceeds 30 seconds or a paginated response exceeds 300 KB. PostgreSQL plans are emitted as test diagnostics so index or sort regressions can be reviewed in CI logs.

The heap measurement is the Node test runner's heap change during API calls. It is not a measurement of Cloudflare Worker isolate memory or browser DOM memory. Browser rendering should be checked separately on a staging deployment with the same synthetic data volume using the browser Performance/Memory tools; production customer data should never be used as a load-test fixture.
