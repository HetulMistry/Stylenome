/**
 * Measures the JavaScript each route of a built web app downloads on first load,
 * in Chromium and without an API. Usage: node benchmarks/web.mjs [dist folder]
 */
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { setTimeout as wait } from "node:timers/promises";
import { chromium } from "@playwright/test";

const dist = resolve(process.argv[2] ?? "apps/web/dist");
const port = 4331;
const origin = `http://127.0.0.1:${port}`;
const item = {
  id: "one",
  kind: "scan",
  name: "example.com",
  url: "https://example.com/",
  status: "completed",
  progress: null,
  failure: null,
  saved: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  palette: ["#294dc4"],
  font: "Arial",
  link: "https://example.test/DESIGN.md",
};
const visitor = { email: null, name: null, devLogin: null };
const answers = {
  "/auth/session": { email: "bench@example.test", name: "Bench" },
  "/library": [item],
};
const routes = [
  "/",
  "/login",
  "/welcome",
  "/scan",
  "/dashboard",
  "/dashboard?tab=mashup",
  "/dashboard/one",
];

const server = spawn("bun", [`${dist}/server/entry.mjs`], {
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(port) },
  stdio: "ignore",
});
try {
  for (let tries = 0; ; tries++) {
    if (
      await fetch(origin).then(
        ({ ok }) => ok,
        () => false,
      )
    )
      break;
    if (tries > 60) throw new Error("The web server did not start.");
    await wait(250);
  }
  const browser = await chromium.launch();
  try {
    for (const route of routes) {
      const page = await browser.newPage();
      const sizes = [];
      await page.route(/\/api\/v1\//, (request) => {
        const path = new URL(request.request().url()).pathname.slice(7);
        const json =
          route === "/login" && path === "/auth/session"
            ? visitor
            : answers[path];
        return json
          ? request.fulfill({ json })
          : request.fulfill({
              status: 404,
              json: { code: "NOT_FOUND", message: "None.", requestId: "" },
            });
      });
      page.on("response", (response) => {
        if (response.request().resourceType() === "script")
          sizes.push(
            response
              .body()
              .then((body) => [body.length, gzipSync(body).length]),
          );
      });
      await page.goto(origin + route, { waitUntil: "networkidle" });
      const all = await Promise.all(sizes);
      const sum = (index) =>
        all.reduce((total, size) => total + size[index], 0);
      console.log(
        JSON.stringify({
          route,
          files: all.length,
          rawKb: +(sum(0) / 1000).toFixed(1),
          gzipKb: +(sum(1) / 1000).toFixed(1),
          hydratedOnLoad: await page.locator("astro-island:not([ssr])").count(),
        }),
      );
      await page.close();
    }
  } finally {
    await browser.close();
  }
} finally {
  server.kill();
}
