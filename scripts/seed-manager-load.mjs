import pg from "pg";
import { readFile } from "node:fs/promises";

const CONFIRMATION = "I_CONFIRM_THIS_IS_A_DISPOSABLE_STAGING_DATABASE";

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(name + " is required.");
  return value;
}

function sqlLiteral(value) {
  return "'" + value.replace(/'/g, "''") + "'";
}

const databaseUrl = required("STAGING_DATABASE_URL");
const expectedDatabase = required("STAGING_DATABASE_NAME");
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

  const template = await readFile(new URL("./seed-manager-load.sql", import.meta.url), "utf8");
  if (template.split("__EXPECTED_STAGING_DATABASE__").length !== 2) {
    throw new Error("Seed SQL must contain exactly one staging database placeholder.");
  }
  await client.query(template.replace("__EXPECTED_STAGING_DATABASE__", expectedDatabase.replace(/'/g, "''")));

  const seeded = await client.query(
    "SELECT run_id::text,run_code,status,customer_count,transaction_count,from_date::text,to_date::text,seeded_at " +
    "FROM public.manager_load_test_runs WHERE status='SEEDED' ORDER BY seeded_at DESC LIMIT 1"
  );
  if (!seeded.rows.length) throw new Error("Seed completed without a SEEDED run record.");

  // The JSON output is intentionally machine-readable for the manual workflow.
  process.stdout.write(JSON.stringify({
    database: actualDatabase,
    ...seeded.rows[0],
    cleanup_command: "npm run cleanup:staging",
  }, null, 2) + "\n");
} catch (error) {
  process.stderr.write("Staging seed failed: " + error.message + "\n");
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
