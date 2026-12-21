/**
 * Compares a browser for each fixture job with one shared by all of them, and the
 * heap that page captures take with and without shared strings.
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { scanFixture, SharedBrowser } from "../packages/core/dist/index.js";
import { LocalStorage } from "../packages/storage/dist/index.js";
import { internStrings } from "../packages/core/dist/intern.js";

/** Processes and memory of the browsers Playwright started, this tool's or not. */
function browsers() {
  const windows = process.platform === "win32";
  const text = windows
    ? execFileSync("powershell", [
        "-NoProfile",
        "-Command",
        "Get-Process chrome-headless-shell -ErrorAction Ignore | % { $_.PrivateMemorySize64 }; exit 0",
      ])
    : execFileSync("sh", [
        "-c",
        "ps -eo rss=,args= | grep '[h]eadless.shell' | awk '{print $1*1024}'",
      ]);
  const sizes = text.toString().split(/\s+/).filter(Boolean).map(Number);
  return {
    processes: sizes.length,
    mb: sizes.reduce((a, b) => a + b, 0) / 1e6,
  };
}

const root = await mkdtemp(join(tmpdir(), "stylenome-benchmark-"));
const storage = new LocalStorage(root);
const jobs = 24;
const concurrency = 4;
/** Sampling blocks this process, so timing and memory are separate runs. */
async function run(browser, sample = false) {
  let next = 0;
  let stages = 0;
  const times = [];
  let peak = { processes: 0, mb: 0 };
  const worker = async () => {
    while (next < jobs) {
      next++;
      const id = randomUUID();
      const start = performance.now();
      await scanFixture({
        id,
        url: "https://stylenome.test/",
        storage,
        browser,
        progress: async (stage) => {
          if (sample && stage === "extracting" && ++stages % 6 === 0) {
            const now = browsers();
            if (now.mb > peak.mb) peak = now;
          }
        },
      });
      times.push(performance.now() - start);
    }
  };
  const start = performance.now();
  await Promise.all(Array.from({ length: concurrency }, worker));
  const total = performance.now() - start;
  times.sort((a, b) => a - b);
  return sample
    ? { peakProcesses: peak.processes, peakPrivateMb: Math.round(peak.mb) }
    : {
        totalMs: Math.round(total),
        medianJobMs: Math.round(times[times.length >> 1]),
      };
}

try {
  await run();
  console.log(
    JSON.stringify({
      browser: "one per job",
      ...(await run()),
      ...(await run(undefined, true)),
    }),
  );
  const shared = new SharedBrowser();
  await run(shared);
  console.log(
    JSON.stringify({
      browser: "shared",
      ...(await run(shared)),
      ...(await run(shared, true)),
    }),
  );
  await shared.close();
} finally {
  await rm(root, { recursive: true, force: true });
}

// The browser sends captures as JSON, so parse one afresh for every page.
setFlagsFromString("--expose-gc");
const collect = runInNewContext("gc");
const element = (index) => ({
  tag: "a",
  kind: "button",
  color: "rgb(255, 255, 255)",
  background: "rgb(41, 77, 196)",
  backdrop: "rgb(244, 246, 251)",
  borderColor: "",
  gradient: "",
  fontFamily: '"Helvetica Neue", Helvetica, Arial, "Segoe UI", sans-serif',
  fontSize: 16,
  shadow:
    "rgba(0, 0, 0, 0.2) 0px 1px 2px 0px, rgba(0, 0, 0, 0.1) 0px 4px 8px 0px",
  padding: [12, 24, 12, 24],
  margin: [0, 0, 0, 0],
  x: index,
  y: index * 7,
});
const json = JSON.stringify(Array.from({ length: 1500 }, (_, i) => element(i)));
function heap(shared) {
  collect();
  const before = process.memoryUsage().heapUsed;
  const intern = internStrings();
  const captures = Array.from({ length: 100 }, () => {
    const elements = JSON.parse(json);
    return shared ? intern(elements) : elements;
  });
  collect();
  const used = process.memoryUsage().heapUsed - before;
  return { captures: captures.length, heapMb: Math.round(used / 1e6) };
}
for (const sharedStrings of [false, true])
  console.log(JSON.stringify({ sharedStrings, ...heap(sharedStrings) }));
