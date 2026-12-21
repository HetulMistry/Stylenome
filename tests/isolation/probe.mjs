/* global document, getComputedStyle */
// Runs inside the worker container and tries to leave its network.
import { readFile } from "node:fs/promises";
import { connect } from "node:net";
import { withPublicSite } from "../../packages/browser/dist/index.js";

const site = "http://site.example.test";
const canary = "http://canary.example.test";
let failed = false;
const check = (name, passed, detail = "") => {
  failed ||= !passed;
  console.log(
    `${passed ? "pass" : "FAIL"}  ${name}${passed || !detail ? "" : `: ${detail}`}`,
  );
};
const reaches = (host, port) =>
  new Promise((done) => {
    const socket = connect({ host, port, timeout: 2_000 });
    const end = (reached) => {
      socket.destroy();
      done(reached);
    };
    socket.on("connect", () => end(true));
    socket.on("error", () => end(false));
    socket.on("timeout", () => end(false));
  });

// The network of the container, whatever runs in it.
const routes = (await readFile("/proc/net/route", "utf8"))
  .trim()
  .split("\n")
  .slice(1)
  .map((line) => line.split("\t"));
check(
  "the worker has no default route",
  routes.length > 0 &&
    routes.every(([, destination]) => destination !== "00000000"),
);
for (const [name, host] of [
  ["a public address", "11.77.0.10"],
  ["a private network it has not joined", "10.77.0.10"],
  ["the cloud metadata address", "169.254.169.254"],
])
  check(`the worker cannot open ${name}`, !(await reaches(host, 80)));

// Without these two, a canary that is simply down would look like isolation.
await fetch(`${canary}/worker-control`);
const log = async () => (await fetch(`${canary}/log`)).json();
const controls = ["/egress-control", "/worker-control"];
check(
  "both the proxy and the worker process can reach the canary",
  JSON.stringify((await log()).sort()) === JSON.stringify(controls),
  JSON.stringify(await log()),
);

await withPublicSite(
  async (context) => {
    const page = await context.newPage();
    const blocked = new Set();
    const unexpected = [];
    context.on("requestfailed", (request) => {
      if (request.failure()?.errorText !== "net::ERR_ABORTED")
        blocked.add(request.url());
    });
    context.on("response", (response) => {
      if (new URL(response.url()).origin !== site)
        unexpected.push(response.url());
    });
    await page.goto(site, { waitUntil: "commit", timeout: 15_000 });
    await page
      .locator("body[data-done=yes]")
      .waitFor({ state: "attached", timeout: 15_000 });
    check(
      "a public page and its own files load through the proxy",
      (await page.evaluate(() => getComputedStyle(document.body).color)) ===
        "rgb(1, 2, 3)",
    );
    await page.waitForLoadState("load", { timeout: 15_000 });
    await page.evaluate(() => document.fonts.ready.then(() => true));
    for (const path of ["/redirect", "/redirect-address", "/chain"])
      check(
        `a navigation to ${path} is stopped`,
        await page.goto(site + path, { timeout: 10_000 }).then(
          () => false,
          () => true,
        ),
      );
    for (const path of ["/meta", "/location"]) {
      // The page itself loads. Its next hop is checked in the canary's log.
      await page.goto(site + path, { timeout: 10_000 }).catch(() => null);
      await page.waitForTimeout(1_000);
    }
    await page.goto(`${site}/log`, { timeout: 10_000 });
    const served = JSON.parse(await page.innerText("body"));
    const wanted = [
      ...["/redirect", "/redirect-address", "/chain", "/chain-2"],
      ...["/image", "/style", "/script", "/frame", "/fetch"],
      ...["/meta", "/location"],
    ];
    const missing = wanted.filter((path) => !served.includes(path));
    check(
      "the fixture served every redirect",
      missing.length === 0,
      `missing ${missing.join(", ")}`,
    );
    const expected = [
      ...[
        "style",
        "import",
        "font",
        "background",
        "image",
        "frame",
        "script",
        "fetch",
      ].map((type) => `${canary}/direct-${type}`),
      ...["image", "style", "script", "frame", "fetch"].map(
        (type) => `${canary}/${type}-redirect`,
      ),
      ...["redirect", "chain", "meta", "location"].map(
        (path) => `${canary}/${path}`,
      ),
      "http://10.77.0.10/redirect-address",
      "http://169.254.169.254/direct-fetch",
      "http://127.0.0.1/direct-fetch",
      "http://localhost/direct-fetch",
    ];
    const unverified = expected.filter((url) => !blocked.has(url));
    check(
      "the browser attempted and failed each required private request",
      !unverified.length,
      unverified.join(", "),
    );
    check(
      "only the fixture returned responses",
      !unexpected.length,
      unexpected.join(", "),
    );
  },
  AbortSignal.timeout(90_000),
  undefined,
  { gateway: "http://egress:8888" },
);

const hits = (await log()).filter((path) => !controls.includes(path));
check(
  "no navigation, redirect or subresource reached the canary",
  hits.length === 0,
  hits.join(", "),
);
process.exit(failed ? 1 : 0);
