// Test-only stand-in for @neondatabase/serverless, backed by a real local PostgreSQL.
import pg from "pg";

export const Pool = pg.Pool;
const pools = new Map();

export function neon(connectionString) {
  if (!pools.has(connectionString)) {
    const options = new URL(connectionString).searchParams.get("options");
    // pg-connection-string versions vary in how URL startup options are passed through.
    // Set the PostgreSQL startup parameter explicitly so each worker pool uses its isolated test schema.
    const poolOptions = { connectionString, max: 20, ...(options ? { options } : {}) };
    pools.set(connectionString, new pg.Pool(poolOptions));
  }
  const pool = pools.get(connectionString);
  return async (first, ...rest) => {
    const tagged = Array.isArray(first) && first.raw;
    const text = tagged ? first.reduce((acc, part, i) => acc + "$" + i + part) : first;
    return (await pool.query(text, tagged ? rest : rest[0])).rows;
  };
}

export async function closeAll() {
  await Promise.all([...pools.values()].map((pool) => pool.end()));
  pools.clear();
}
