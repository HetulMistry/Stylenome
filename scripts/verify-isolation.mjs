// Verifies that the worker container and its browser cannot reach a private or
// unapproved address. Uses only containers on internal Docker networks.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("..", import.meta.url));
const docker = (args, options = {}) =>
  spawnSync("docker", ["compose", ...args], {
    cwd,
    stdio: "inherit",
    encoding: "utf8",
    ...options,
  });
const required = (args) => {
  const { status, error } = docker(args);
  if (status !== 0)
    throw error ?? new Error(`docker compose ${args.join(" ")} failed`);
};

/** The released files must keep the worker on internal networks only. */
function checkDeployment(files) {
  const { status, stdout } = docker(
    [...files.flatMap((file) => ["-f", file]), "config", "--format", "json"],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  if (status !== 0) throw new Error(`Could not read ${files.join(" and ")}`);
  const { services, networks } = JSON.parse(stdout);
  const joined = Object.keys(services.worker.networks ?? {});
  const open = joined.filter((name) => !networks[name]?.internal);
  if (!joined.length || open.length || services.worker.network_mode)
    throw new Error(
      `The worker in ${files.join(" and ")} has a route out: ${open.join(", ") || "default network"}`,
    );
  console.log(
    `pass  the worker in ${files.join(" and ")} has only internal networks`,
  );
}

// A project of its own, so a running Stylenome stack is left alone.
const stack = [
  ...["-p", "stylenome-isolation"],
  ...["-f", "compose.yml", "-f", "compose.isolation.yml"],
];
try {
  checkDeployment(["compose.yml"]);
  checkDeployment(["compose.yml", "compose.vps.yml"]);
  required([...stack, "build", "worker"]);
  required([
    ...stack,
    "up",
    "-d",
    "--no-build",
    "--wait",
    "site",
    "canary",
    "egress",
  ]);
  required([
    ...stack,
    ...["run", "--rm", "--no-deps", "-T", "worker"],
    ...["node", "/app/tests/isolation/probe.mjs"],
  ]);
  console.log("Worker network isolation verified.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  docker([...stack, "down", "-v", "--remove-orphans", "--timeout", "2"]);
}
