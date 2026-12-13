import { readFile, readdir } from "node:fs/promises";
import pg from "pg";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("Set DATABASE_URL before migrating.");
const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 5000 });
try {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(897143215)");
    await client.query(`CREATE TABLE IF NOT EXISTS stylenome_migrations (
      name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const directory = new URL("../migrations/", import.meta.url);
    for (const file of (await readdir(directory))
      .filter((name) => /^\d{4}_[a-z_]+\.sql$/.test(name))
      .sort()) {
      const result = await client.query(
        "SELECT 1 FROM stylenome_migrations WHERE name = $1",
        [file],
      );
      if (result.rowCount) continue;
      await client.query(await readFile(new URL(file, directory), "utf8"));
      await client.query(
        "INSERT INTO stylenome_migrations (name) VALUES ($1)",
        [file],
      );
      console.log(`Applied ${file}`);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}
