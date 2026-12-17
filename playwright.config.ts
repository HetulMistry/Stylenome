import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  use: { baseURL: "http://127.0.0.1:4329" },
  webServer: {
    command: "bun apps/web/dist/server/entry.mjs",
    env: { HOST: "127.0.0.1", PORT: "4329" },
    timeout: 20_000,
    url: "http://127.0.0.1:4329",
  },
});
