# Manager staging dataset and website test

This is the end-to-end staging path for checking the real deployed Manager website against a realistic dataset in the **same PostgreSQL tables used by the website**. It is intentionally separate from the fast CI fixture, which creates a disposable PostgreSQL schema and never touches `public`.

## Safety requirements

- Use a dedicated staging database and a staging Worker deployment whose `DATABASE_URL` points to that exact database.
- Never use the production database URL, production Worker URL, or production Manager secret.
- The seed and cleanup scripts require the exact staging database name plus the explicit confirmation value `I_CONFIRM_THIS_IS_A_DISPOSABLE_STAGING_DATABASE`.
- The SQL checks `current_database()` against the configured exact database name before changing data.
- Only one active seed run is allowed. Synthetic customers are marked by a unique run UUID in their name and `example.invalid` email address. Synthetic transactions use a unique `loadtest:` operation ID prefix.
- The dataset stays in staging after a successful website test so the pages can be inspected manually. Cleanup is explicit and scoped to one run UUID.

The seed adds one small metadata table named `manager_load_test_runs` in the staging database. It inserts 10,000 customers and 100,000 ledger rows into the existing `customers` and `transactions` tables. It does not change application code, production records, customer balances outside the synthetic customers, or manager authentication settings.

## Dataset shape

| Record type | Count |
|---|---:|
| Synthetic customers | 10,000 |
| EARN purchases | 80,000 |
| REDEEM transactions | 10,000 |
| REFUND reversals | 10,000 |
| Total transactions | 100,000 |

Customer registration dates and ledger timestamps span the latest 30 local business days. Customers have varied names, generated 15-digit synthetic phone strings, `example.invalid` email addresses, points, spending, and loyalty tiers. One third of customers have a purchase reversal; the remaining customers have a redemption reversal. The database's normal refund trigger validates every reversal.

## Configure a staging deployment

Create a separate Neon/PostgreSQL staging database using the current application schema and migrations. Deploy a staging Worker configured with that database's connection string. Do not point a staging website at production data.

The seed and smoke-test commands need these environment variables:

- `STAGING_DATABASE_URL`: direct PostgreSQL connection string for the staging database.
- `STAGING_DATABASE_NAME`: exact value returned by `SELECT current_database()`.
- `STAGING_SEED_CONFIRMATION`: exactly `I_CONFIRM_THIS_IS_A_DISPOSABLE_STAGING_DATABASE`.
- `STAGING_BASE_URL`: deployed staging Worker origin, including `https://`.
- `STAGING_ADMIN_SECRET`: the staging Manager admin secret.
- `LOAD_TEST_RUN_ID`: returned by the seed command; required for smoke test and cleanup.

Keep these values in your local environment or GitHub Actions staging environment secrets. Never commit them or put them in SQL source files.

## Seed the database

Install dependencies, then run:

```bash
npm ci
npm run seed:staging
```

The command executes `scripts/seed-manager-load.sql` against the exact named staging database. It prints JSON containing the generated `run_id`, date range, and record counts. Save the run ID; it uniquely identifies the dataset for the website test and cleanup.

The SQL file can also be opened in a PostgreSQL SQL editor, but first replace `__EXPECTED_STAGING_DATABASE__` with the exact staging database name. The same database-name guard is retained in the SQL itself.

## Test the deployed website

Set `LOAD_TEST_RUN_ID` to the run ID printed by the seed command, then run:

```bash
npm run test:staging
```

This is an HTTP end-to-end test against `STAGING_BASE_URL`, not an in-process call to `handleManager`. It verifies that:

1. The live `/manager` page is served and contains the dashboard sections.
2. Manager login works and the deployed site issues a valid Manager session.
3. The live customer API returns exactly 10,000 matching synthetic customers, including first and last pages.
4. Customer profiles return the expected 10-row transaction history.
5. The live transaction API returns all 100,000 matching rows across first and last pages, with correct filtered purchase and refund totals.
6. Overview and daily analytics include the seeded activity.
7. The live read-only integrity endpoint reports no inconsistent customers, invalid transactions, duplicate phone groups, or duplicate refund references.

The script prints endpoint timings and response sizes. It logs out after the test. It does not print the admin secret, database URL, or customer contact data.

## Manual browser verification

After the HTTP test passes, open the staging `/manager` page in a real browser and sign in normally. Search for the prefix `LOADTEST-<run_id>` (use the complete UUID from the seed output). Inspect the customer first and last pages, customer profiles, transaction first and last pages, the 30-day overview charts, and the integrity screen.

For browser rendering and memory, use Chrome/Edge DevTools on the staging page: record a Performance trace while switching tabs and moving between pages; take a Memory heap snapshot before and after repeated page navigation; check that the dashboard never renders all 10,000 customers or all 100,000 transactions into one DOM table. The server APIs are paginated, so the browser should only render the current page and the 10-row or 50-row profile history.

## Cleanup

When manual inspection is finished, run:

```bash
npm run cleanup:staging
```

Set `LOAD_TEST_RUN_ID` to the exact run ID being removed. Cleanup first verifies the exact staging database, the run marker, and the expected customer count. It deletes that run's QR history, refund rows, original ledger rows, customers, and run marker inside one transaction. It does not reset serial sequences and does not delete unrelated customers or transactions.

You may also use `scripts/cleanup-manager-load.sql` directly after replacing `__EXPECTED_STAGING_DATABASE__` and `__LOAD_TEST_RUN_ID__`.

## Optional GitHub Actions run

The manual-only workflow `.github/workflows/manager-staging-e2e.yml` requires an explicit staging confirmation input and these staging environment secrets: `STAGING_DATABASE_URL`, `STAGING_DATABASE_NAME`, `STAGING_BASE_URL`, and `STAGING_ADMIN_SECRET`. The workflow itself supplies the confirmation value only after the manual confirmation input is selected. It seeds and tests the staging deployment, then deliberately leaves the synthetic dataset available for browser inspection. Run the cleanup command after inspection.
