import pg from "pg";
import { readFile } from "node:fs/promises";

const CONFIRMATION = "I_CONFIRM_THIS_IS_A_DISPOSABLE_STAGING_DATABASE";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(name + " is required.");
  return value;
}

const databaseUrl = required("STAGING_DATABASE_URL");
const expectedDatabase = required("STAGING_DATABASE_NAME");
const runId = required("LOAD_TEST_RUN_ID");
if (!UUID.test(runId)) throw new Error("LOAD_TEST_RUN_ID must be a valid UUID.");
if (process.env.STAGING_SEED_CONFIRMATION !== CONFIRMATION) {
  throw new Error("Set STAGING_SEED_CONFIRMATION exactly to: " + CONFIRMATION);
}

const client = new pg.Client({ connectionString: databaseUrl, connectionTimeoutMillis: 10000 });
try {
  await client.connect();
  const result = await client.query("SELECT current_database() AS name");
  const actualDatabase = result.rows[0]?.name;
  if (actualDatabase !== expectedDatabase) {
    throw new Error("Connected database is '" + actualDatabase + "', not the explicitly approved staging database '" + expectedDatabase + "'.");
  }

  const template = await readFile(new URL("./cleanup-manager-load.sql", import.meta.url), "utf8");
  if (template.split("__EXPECTED_STAGING_DATABASE__").length !== 2 ||
      template.split("__LOAD_TEST_RUN_ID__").length !== 2) {
    throw new Error("Cleanup SQL must contain exactly one database placeholder and one run ID placeholder.");
  }
  const sql = template
    .replace("__EXPECTED_STAGING_DATABASE__", expectedDatabase.replace(/'/g, "''"))
    .replace("__LOAD_TEST_RUN_ID__", runId);
  await client.query(sql);

  const remaining = await client.query(
    "SELECT count(*)::int AS customers FROM public.customers " +
    "WHERE email LIKE 'loadtest+' || $1 || '-%@example.invalid'",
    [runId]
  );
  if (remaining.rows[0].customers !== 0) {
    throw new Error("Cleanup finished but synthetic customers remain for run " + runId + ".");
  }
  process.stdout.write(JSON.stringify({
    database: actualDatabase,
    run_id: runId,
    removed: true,
    remaining_customers: 0,
  }, null, 2) + "\n");
} catch (error) {
  process.stderr.write("Staging cleanup failed: " + error.message + "\n");
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
