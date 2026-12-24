import { Database } from "./index.js";

const url = process.env.DATABASE_URL;
const installation = process.argv[2];
if (!url || !installation || process.argv.length !== 3)
  throw new Error("Set DATABASE_URL and specify one installation name.");

const db = new Database(url);
try {
  await db.resetSessions(installation);
  console.log(
    "Session key rotated. All users of this installation must log in again.",
  );
} catch (error) {
  // Database errors can include query parameters, including the new key.
  console.error(
    error instanceof Error &&
      (error.message === "Unknown installation." ||
        error.message === "Stop the Stylenome API before resetting sessions.")
      ? error.message
      : "Session reset failed. Check the database and migrations.",
  );
  process.exitCode = 1;
} finally {
  await db.close();
}
