import { spawnSync } from "node:child_process";

// Starts the Compose databases only when .env points at their ports, because
// local mode also runs without a database or with your own.
const { MONGODB_URL = "", REDIS_URL = "" } = process.env;
const local = (port) => new RegExp(`@(127\\.0\\.0\\.1|localhost):${port}\\b`);

if (local(17017).test(MONGODB_URL) || local(16379).test(REDIS_URL)) {
  const { status } = spawnSync(
    "docker",
    ["compose", "-f", "compose.dev.yml", "up", "-d", "--wait"],
    { stdio: "inherit" },
  );
  if (status !== 0) {
    console.error(
      "The databases in .env did not start. Check that Docker is running, or remove MONGODB_URL and REDIS_URL from .env to run without them.",
    );
    process.exit(1);
  }
}
