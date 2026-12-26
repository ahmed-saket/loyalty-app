# Architecture — Nafaes Al-Daar Loyalty Worker

The application follows an incremental Clean Architecture layout implemented in native JavaScript ES modules for the Cloudflare Workers runtime (no added framework or ORM).

## Layer Diagram

```mermaid
flowchart LR
  subgraph Presentation["Presentation Layer"]
    Routes["src/presentation/http/routes/*"]
    Controllers["src/presentation/http/controllers/*"]
    Validators["src/presentation/http/validators/*"]
    Responses["src/presentation/http/responses/*"]
    UI["src/presentation/ui/index.js & src/ui/*"]
  end

  subgraph Application["Application Layer"]
    UseCases["src/application/use-cases/*"]
    Ports["src/application/ports/*"]
  end

  subgraph Domain["Domain Layer (pure JS)"]
    Entities["src/domain/entities/*"]
    ValueObjects["src/domain/value-objects/*"]
    Policies["src/domain/policies/*"]
    Errors["src/domain/errors/*"]
  end

  subgraph Infrastructure["Infrastructure Layer"]
    Neon["src/infrastructure/persistence/neon/*"]
    Security["src/infrastructure/security/*"]
    CF["src/infrastructure/cloudflare/*"]
  end

  Bootstrap["src/bootstrap/container.js & src/index.js"]

  Presentation --> Application
  Application --> Domain
  Infrastructure -. implements .-> Ports
  Infrastructure --> Domain
  Bootstrap --> Presentation
  Bootstrap --> Application
  Bootstrap --> Infrastructure
```

Dependency direction is strictly enforced by automated tests in `test/clean-architecture.test.mjs`:

- **Domain** imports nothing outside `src/domain/`.
- **Application** imports only `src/domain/` and `src/application/` (zero SQL, Neon, Cloudflare, or HTTP types).
- **Infrastructure** implements repository, unit-of-work, security, and runtime ports consumed by Application.
- **Presentation** handles routing, request validation, HTTP cookies/headers, response formatting, and UI rendering, delegating business operations to Application use cases.
- **Composition Root** (`src/index.js` + `src/bootstrap/container.js`) stays lightweight and wires dependencies per request.

## Module Responsibilities

| Layer | Module | Responsibility |
|---|---|---|
| Domain | `src/domain/errors/domain-error.js` | Status-aware pure domain errors (`ValidationError`, `UnauthorizedError`, `ForbiddenError`, `NotFoundError`, `ConflictError`). |
| Domain | `src/domain/value-objects/money.js` | `BigInt` cents arithmetic (`moneyToCents`, `parseStrictMoneyCents`, `formatCents`, `centsToNumber`, `roundMoney`). |
| Domain | `src/domain/value-objects/points.js` | Integer points guards, UUID operation ID validation, positive transaction ID parsing. |
| Domain | `src/domain/policies/tier-policy.js` | Single authoritative source of truth for Bronze (0), Silver (300), and Gold (1,000) tier rules and progress calculation. |
| Domain | `src/domain/policies/loyalty-policy.js` | 5 LYD per point earning rule (2x multiplier supported) and January 2027 registration bonus eligibility. |
| Domain | `src/domain/policies/voucher-policy.js` | 200-point = 100 LYD voucher redemption, application, cancellation, and restoration rules. |
| Domain | `src/domain/entities/customer.js` | Libyan phone normalization, digit localization, email/DOB/PIN validation, scope-safe customer DTO serialization. |
| Domain | `src/domain/entities/transaction.js` | Operation idempotency matching, reversal eligibility, earn/redeem/refund state transitions. |
| Domain | `src/domain/entities/invoice.js` | Sale invoice validation, idempotency matching, eligible points math, invoice numbering. |
| Domain | `src/domain/entities/voucher.js` | Voucher status constants, UUID check, manager correction reason validation. |
| Application | `src/application/ports/*` | Contract definitions for `unit-of-work`, `customer-repository`, `transaction-repository`, `invoice-repository`, and `voucher-repository`. |
| Application | `src/application/use-cases/*` | `register-customer`, `login-customer`, `earn-points`, `redeem-points`, `refund-transaction`, `create-sale-invoice`, `manage-voucher`, `generate-manager-report`. |
| Infrastructure | `src/infrastructure/persistence/neon/*` | PostgreSQL/Neon adapters for customers, transactions, invoices, vouchers, and `postgres-unit-of-work.js` (enforcing `BEGIN`, `lock_timeout='5s'`, `statement_timeout='15s'`, `COMMIT`, and `ROLLBACK`). |
| Infrastructure | `src/infrastructure/security/*` | Web Crypto adapter (PBKDF2-SHA256 100k iterations, SHA-256, constant-time compare, UUID/token/voucher-code generation) and session/rate-limit adapter. |
| Infrastructure | `src/infrastructure/cloudflare/worker-adapters.js` | Worker environment config extraction, Neon client construction, and client IP extraction. |
| Presentation | `src/presentation/http/*` | Route dispatchers (`customer`, `staff`, `sales`, `voucher`, `manager`), controllers, request validators, and security-header response helpers. |
| Presentation | `src/presentation/ui/index.js` | Re-exports existing Arabic RTL HTML/CSS/JS UI renderers and manager dashboard. |
| Bootstrap | `src/bootstrap/container.js` | Wires adapters into application use cases for each incoming Worker request. |
| Entry | `src/index.js` | Lightweight Cloudflare Worker entry point dispatching public shell, app-update, and API routes. |

## Transaction Boundaries & Database Adapter Behavior

All mutating financial and registration flows run inside `unitOfWork.run(async ({ customers, transactions, invoices, vouchers }) => ...)`. The Neon PostgreSQL adapter (`postgres-unit-of-work.js`) preserves:

- Row-level locking (`SELECT ... FOR UPDATE`) on customers, transactions, invoices, and vouchers.
- Atomic `BEGIN` / `COMMIT` with guaranteed `ROLLBACK` on any thrown error.
- Short lock timeout (`5s`) and statement timeout (`15s`) so stuck locks fail safely.
- Database-level uniqueness (`operation_id`, `reference_tx_id`, `(issue_operation_id, issue_ordinal)`) and trigger-enforced refund invariants (`validate_loyalty_refund_reference`).
- Backward compatibility facades (`src/loyalty.js`, `src/sales.js`, `src/qr.js`, `src/auth.js`, `src/customer-security.js`, `src/manager.js`) remain intact for incremental migration and existing scripts/tests.
