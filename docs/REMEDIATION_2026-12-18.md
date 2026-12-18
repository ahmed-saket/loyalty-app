# Full-system remediation notes — 18 December 2026

Branch: `remediation/full-system-2026-12-18`

This branch contains application-code and test changes only. It does not deploy a Worker, apply a Neon migration, modify customer data, or change production Cloudflare settings.

## Changes

- Customer sign-in no longer returns card details or transaction history on the basis of a phone number alone. An enrolled device is required.
- A new device can be paired only by an authenticated cashier after the customer has been identified by membership QR and the membership has been checked.
- Duplicate self-registration no longer reveals an existing card or regenerates its QR.
- Staff PIN enforcement is mandatory in application code. Legacy `pin_enabled=false` values no longer bypass staff authentication; the disable control is removed and the API rejects disable requests.
- Refund operations require the exact original transaction ID. The implicit "latest transaction" fallback is removed.
- Push delivery is paused unless VAPID public/private keys and a non-placeholder monitored contact URI are configured. Manager readiness diagnostics now report the VAPID contact state.
- Regression tests cover the new access, pairing, PIN, refund, and VAPID behavior.

## Validation boundaries

- GitHub Actions is the source of truth for the full test run on this branch.
- Neon inspection was unavailable during the initial audit ("project not found"). Production migration state, production constraints, and live balance reconciliation therefore remain unverified.
- The current Cloudflare Worker has the VAPID key bindings, but the live `VAPID_SUBJECT` is still a placeholder. A real monitored contact address or HTTPS URL must be supplied in the Worker configuration before push delivery can resume.
- Cloudflare account-level two-factor enforcement is outside this application branch and remains an account-security action.
- No production deployment or database migration has been performed.

## Required production rollout after review

1. Reconnect the correct Neon project and inspect schema/migration state.
2. Test cashier-assisted device pairing against a disposable staging database and browser.
3. Configure a real monitored `VAPID_SUBJECT`.
4. Review the PR, CI results, and migration compatibility.
5. Deploy only after explicit approval.
