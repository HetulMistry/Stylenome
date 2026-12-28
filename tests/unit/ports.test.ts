import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

// Windows reserves changing blocks of ports from 49152 up, so a port there
// works until a restart and then fails to bind.
it("publishes Compose ports below the range Windows reserves from", () => {
  const files = readdirSync(".").filter((name) =>
    /^compose.*\.yml$/.test(name),
  );
  const ports = files.flatMap((file) =>
    [
      ...readFileSync(file, "utf8").matchAll(
        /^\s*- "(?:[\d.]+:)?(\d+):\d+(?:\/\w+)?"/gm,
      ),
    ].map((match) => ({ file, port: Number(match[1]) })),
  );
  expect(ports).toContainEqual({ file: "compose.dev.yml", port: 15433 });
  expect(ports.filter(({ port }) => port >= 49152)).toEqual([]);
});
