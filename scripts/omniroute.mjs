import { spawn } from "node:child_process";

// Always exits with 0: turbo stops the web app and API when a sibling task fails.
const origin = "http://127.0.0.1:20128";
const { STYLENOME_AI_PROVIDER, STYLENOME_AI_BASE_URL } = process.env;

if (
  STYLENOME_AI_PROVIDER?.trim() !== "omniroute" ||
  STYLENOME_AI_BASE_URL?.trim()
) {
  console.log("Skipped: .env does not use OmniRoute on its default address.");
} else if (
  await fetch(origin, { signal: AbortSignal.timeout(5000) }).catch(() => null)
) {
  console.log(`Already running: ${origin}/dashboard`);
} else {
  console.log(`Starting the OmniRoute dashboard: ${origin}/dashboard`);
  const stopped = () =>
    console.error(
      "OmniRoute is not running. Stylenome keeps running without AI. See docs/omniroute.md.",
    );
  spawn("docker", ["compose", "-f", "compose.dev.yml", "up", "omniroute"], {
    stdio: "inherit",
  })
    .on("error", stopped)
    .on("exit", (code) => code && stopped());
}
