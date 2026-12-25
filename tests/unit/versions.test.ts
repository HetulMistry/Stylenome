import { existsSync, readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { version } from "../../packages/contracts/src/index.js";

const read = (path: string) => readFileSync(path, "utf8");
const manifest = (path: string) =>
  JSON.parse(read(`${path}/package.json`)) as { version: string };

it("gives the application one version, apart from the published libraries", () => {
  const script = read("scripts/github-packages.mjs");
  const published = [
    ...script
      .slice(script.indexOf("descriptions = {"), script.indexOf("\n};"))
      .matchAll(/^ {2}"?([a-z-]+)"?:/gm),
  ].map(([, name]) => name!);
  expect(published).toHaveLength(8);
  const paths = ["apps", "packages"].flatMap((folder) =>
    readdirSync(folder)
      .filter(
        (name) =>
          existsSync(`${folder}/${name}/package.json`) &&
          (folder === "apps" || !published.includes(name)),
      )
      .map((name) => `${folder}/${name}`),
  );
  for (const path of paths) expect(manifest(path).version, path).toBe(version);
  expect(manifest(".").version).toBe(version);
  expect(read("packages/mcp/src/server.ts")).toContain(`version: "${version}"`);
});
