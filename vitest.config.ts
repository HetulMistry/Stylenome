import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const packages = new URL("./packages/", import.meta.url);
const aliases = [
  {
    find: "@stylenome/contracts/limits",
    replacement: fileURLToPath(new URL("contracts/src/limits.ts", packages)),
  },
  ...readdirSync(packages, { withFileTypes: true })
    .filter(
      (entry) => entry.isDirectory() && entry.name !== "typescript-config",
    )
    .map(({ name }) => ({
      find: `@stylenome/${name}`,
      replacement: fileURLToPath(new URL(`${name}/src/index.ts`, packages)),
    })),
];

export default defineConfig({
  resolve: { alias: aliases },
  test: {
    exclude: ["**/node_modules/**", "**/dist/**", "tests/e2e/**", "data/**"],
    testTimeout: 50_000,
  },
});
