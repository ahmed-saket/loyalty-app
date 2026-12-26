import { Pool } from "@neondatabase/serverless";
import { createNeonCustomerRepository } from "./customer-repository.js";
import { createNeonTransactionRepository } from "./transaction-repository.js";
import { createNeonInvoiceRepository } from "./invoice-repository.js";
import { createNeonVoucherRepository } from "./voucher-repository.js";

/**
 * Wraps a raw `(fn) => fn(query)` transaction runner into the application
 * UnitOfWork port yielding transaction-scoped Neon repositories.
 */
export function createRepositoryUnitOfWork(txRunner) {
  if (typeof txRunner !== "function") {
    throw new Error("Transaction runner is required.");
  }
  return {
    run(fn) {
      return txRunner(async (query) => {
        const scope = {
          customers: createNeonCustomerRepository(query),
          transactions: createNeonTransactionRepository(query),
          invoices: createNeonInvoiceRepository(query),
          vouchers: createNeonVoucherRepository(query),
        };
        return fn(scope);
      });
    },
  };
}

/**
 * Cloudflare Worker-safe PostgreSQL transaction runner using a short-lived
 * Neon serverless Pool per transactional operation, enforcing lock and
 * statement timeouts and guaranteed ROLLBACK on error.
 */
export function createPoolTxRunner(databaseUrl) {
  return async (fn) => {
    const pool = new Pool({ connectionString: databaseUrl });
    try {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        // Fail (and roll back) rather than hang on a stuck row lock.
        await client.query("SET LOCAL lock_timeout = '5s'; SET LOCAL statement_timeout = '15s'");
        const result = await fn((text, params) => client.query(text, params));
        await client.query("COMMIT");
        return result;
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    } finally {
      await pool.end();
    }
  };
}

export function createPostgresUnitOfWork(databaseUrl) {
  return createRepositoryUnitOfWork(createPoolTxRunner(databaseUrl));
}
