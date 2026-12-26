import { neon } from "@neondatabase/serverless";
import { getClientIp } from "../../auth.js";
import { createPoolTxRunner, createRepositoryUnitOfWork } from "../persistence/neon/postgres-unit-of-work.js";

/**
 * Cloudflare Worker runtime adapters: environment config extraction,
 * database client construction, and request metadata helpers.
 */
export function readWorkerConfig(env = {}) {
  return {
    brandName: env.BRAND_NAME || "نفائس الدار",
    currency: env.CURRENCY || "د.ل",
    businessTimeZone: env.BUSINESS_TZ || "Africa/Tripoli",
    databaseUrl: env.DATABASE_URL || "",
    hasDatabase: Boolean(env.DATABASE_URL),
  };
}

export function createNeonQueryFn(sql) {
  return async (text, params = []) => {
    const rows = await sql(text, params);
    return { rows: Array.isArray(rows) ? rows : [] };
  };
}

export function createDatabaseAdapters(databaseUrl) {
  const sql = neon(databaseUrl);
  const txRunner = createPoolTxRunner(databaseUrl);
  const unitOfWork = createRepositoryUnitOfWork(txRunner);
  const query = createNeonQueryFn(sql);
  return { sql, txRunner, unitOfWork, query };
}

export { getClientIp };
