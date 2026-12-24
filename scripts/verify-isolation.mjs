// Verifies that the scanner container and its browser cannot reach a private or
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

/** The released files must leave the egress gateway as the only way out. */
function checkDeployment(files) {
  const { status, stdout } = docker(
    [
      ...files.flatMap((file) => ["-f", file]),
      ...["--profile", "*", "config", "--format", "json"],
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  if (status !== 0) throw new Error(`Could not read ${files.join(" and ")}`);
  const { services, networks } = JSON.parse(stdout);
  const joined = (name) => Object.keys(services[name].networks ?? {});
  for (const name of ["scanner", "worker"].filter((key) => services[key])) {
    const open = joined(name).filter((network) => !networks[network]?.internal);
    if (!joined(name).length || open.length || services[name].network_mode)
      throw new Error(
        `The ${name} in ${files.join(" and ")} has a route out: ${open.join(", ") || "default network"}`,
      );
  }
  // Whatever shares a network with the gateway is one policy mistake away.
  const near = Object.keys(services).filter(
    (name) =>
      name !== "egress" &&
      joined(name).some((network) => joined("egress").includes(network)),
  );
  if (near.join() !== "scanner")
    throw new Error(`The egress gateway shares a network with ${near}`);
  console.log(
    `pass  ${files.join(" and ")}: the only way out is the egress gateway`,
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
  checkDeployment(["compose.dev.yml"]);
  required([...stack, "build", "scanner"]);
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
    ...["run", "--rm", "--no-deps", "-T", "scanner"],
    ...["node", "/app/tests/isolation/probe.mjs"],
  ]);
  console.log("Scanner network isolation verified.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  docker([...stack, "down", "-v", "--remove-orphans", "--timeout", "2"]);
}
