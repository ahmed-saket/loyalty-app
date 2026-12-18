// Test-only stand-in for @neondatabase/serverless, backed by a real local PostgreSQL.
import pg from "pg";

const pools = new Map();

function schemaFromConnectionString(connectionString) {
  const options = new URL(connectionString).searchParams.get("options") || "";
  return options.match(/search_path=([A-Za-z0-9_]+)/)?.[1] || null;
}

export class Pool extends pg.Pool {
  constructor(config = {}) {
    super(config);
    this.testSchema = typeof config === "string"
      ? schemaFromConnectionString(config)
      : (config.connectionString ? schemaFromConnectionString(config.connectionString) : null);
  }

  setTestSearchPath(client) {
    if (!this.testSchema) return Promise.resolve();
    return client.query('SET search_path TO "' + this.testSchema + '"');
  }

  connect(callback) {
    if (typeof callback === "function") {
      return super.connect((error, client, release) => {
        if (error) return callback(error);
        this.setTestSearchPath(client).then(
          () => callback(null, client, release),
          (searchPathError) => {
            release(searchPathError);
            callback(searchPathError);
          }
        );
      });
    }

    return super.connect().then(async (client) => {
      try {
        await this.setTestSearchPath(client);
        return client;
      } catch (error) {
        client.release(error);
        throw error;
      }
    });
  }
}

export function neon(connectionString) {
  if (!pools.has(connectionString)) {
    pools.set(connectionString, new Pool({ connectionString, max: 20 }));
  }
  const pool = pools.get(connectionString);
  return async (first, ...rest) => {
    const tagged = Array.isArray(first) && first.raw;
    const text = tagged ? first.reduce((acc, part, i) => acc + "$" + i + part) : first;
    const values = tagged ? rest : rest[0];
    const client = await pool.connect();
    try {
      await pool.setTestSearchPath(client);
      return (await client.query(text, values)).rows;
    } finally {
      client.release();
    }
  };
}

export async function closeAll() {
  await Promise.all([...pools.values()].map((pool) => pool.end()));
  pools.clear();
}
