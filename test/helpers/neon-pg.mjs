// Test-only stand-in for @neondatabase/serverless, backed by the CI PostgreSQL service.
import pg from "pg";

const pools = new Map();
export const Pool = pg.Pool;

export function neon(connectionString) {
  if (!pools.has(connectionString)) pools.set(connectionString, new pg.Pool({ connectionString, max: 20 }));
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
