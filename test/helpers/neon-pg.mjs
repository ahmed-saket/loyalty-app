// Test-only stand-in for @neondatabase/serverless, backed by a real local PostgreSQL.
import pg from "pg";

export const Pool = pg.Pool;
const pools = new Map();

export function neon(connectionString) {
  if (!pools.has(connectionString)) {
    const options = new URL(connectionString).searchParams.get("options") || "";
    const schemaMatch = options.match(/(?:^|\\s)-c\\s+search_path=([A-Za-z0-9_]+)/);
    const pool = new pg.Pool({ connectionString, max: 20 });
    if (schemaMatch) {
      const schema = schemaMatch[1];
      // Apply the same isolated schema to every connection created by this pool.
      pool.on("connect", (client) => {
        client.query("SET search_path TO \"" + schema + "\"").catch((error) => {
          console.error("Unable to set PostgreSQL test search_path:", error.message);
        });
      });
    }
    pools.set(connectionString, pool);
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
