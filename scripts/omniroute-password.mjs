// Runs inside the OmniRoute image, which has no reset command of its own.
import { createInterface } from "node:readline/promises";
import bcrypt from "bcryptjs";
import Sqlite from "better-sqlite3";

const db = new Sqlite("/app/data/storage.sqlite", { fileMustExist: true });

async function main() {
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  const password = await prompt.question("New password (min 8 characters): ");
  prompt.close();
  if (password.length < 8) throw new Error("Use at least 8 characters.");
  const save = db.prepare(
    "INSERT OR REPLACE INTO key_value (namespace, key, value) VALUES ('settings', ?, ?)",
  );
  db.transaction(() => {
    save.run("password", JSON.stringify(bcrypt.hashSync(password, 12)));
    save.run("requireLogin", "true");
    // In Docker the setup wizard cannot save a first password, so it is skipped.
    save.run("setupComplete", "true");
    // A passkey-only login would keep refusing the new password.
    db.prepare(
      "UPDATE key_value SET value = '\"on\"' WHERE namespace = 'settings' AND key = 'passkeyMode' AND value IN ('only', '\"only\"')",
    ).run();
  })();
  console.log("Password changed. Connected services are kept.");
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
