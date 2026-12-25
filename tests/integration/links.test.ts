import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium } from "@playwright/test";
import { expect, it } from "vitest";
import { captureMotion } from "../../packages/core/src/motion.js";
import {
  installStage,
  motionFiles,
  motionReportSchema,
} from "../../packages/motion/src/index.js";
import { scenePage } from "../fixtures/scene.js";
import { threeFiles, threePage } from "../fixtures/three-scene.js";

const linkedPage = `<!doctype html>
<html lang="en"><head><title>Linked fixture</title><style>
body { margin: 0; font: 16px Arial, sans-serif; height: 5400px; }
#track { height: 2700px; margin-top: 900px; }
#pin { position: sticky; top: 0; height: 900px; background: #eee; }
#wide { width: 600px; height: 200px; background: #294dc4; }
#tilt { position: fixed; top: 20px; left: 20px; width: 200px; height: 120px; background: #0a7; }
#clock { width: 80px; height: 80px; background: #c40; }
.mark::before { content: ""; display: block; width: 30px; height: 30px; background: #111; animation: blink 700ms linear infinite; }
@keyframes blink { 50% { opacity: 0; } }
</style></head><body>
<div id="clock"></div><p class="mark">Mark</p><div id="tilt">Tilt</div>
<div id="track"><div id="pin"><div id="wide">Wide</div></div></div>
<script>
addEventListener("scroll", () => { const t = Math.min(1, Math.max(0, (scrollY - 900) / 1800)); document.getElementById("wide").style.transform = "translateX(" + -400 * t + "px)"; });
addEventListener("pointermove", (e) => { document.getElementById("tilt").style.transform = "translate(" + 30 * (e.clientX / innerWidth * 2 - 1) + "px, 0px)"; });
let turn = 0; setInterval(() => { document.getElementById("clock").style.transform = "rotate(" + (turn += 7) + "deg)"; }, 50);
</script></body></html>`;

async function capture(html: string) {
  const server = createServer((request, response) => {
    const script = threeFiles[request.url!];
    if (request.url === "/")
      response.writeHead(200, { "content-type": "text/html" }).end(html);
    else if (script)
      response
        .writeHead(200, { "content-type": "text/javascript" })
        .end(script);
    else response.writeHead(404).end();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  try {
    const report = await captureMotion({
      url: "http://site.example/",
      resolve: () => Promise.resolve({ address: "127.0.0.1", port }),
    });
    if (report.schemaVersion !== "2") throw Error("old report");
    return report;
  } finally {
    server.close();
  }
}

it("tells apart what follows scrolling, the pointer and only time", async () => {
  const report = await capture(linkedPage);
  const of = (input: string, selector: RegExp) =>
    report.links?.find(
      (link) => link.input === input && selector.test(link.selector),
    );

  const wide = of("scroll", /#wide/)!;
  expect(wide.range![0]).toBeGreaterThanOrEqual(680);
  expect(wide.range![0]).toBeLessThanOrEqual(900);
  expect(wide.range![1]).toBeGreaterThanOrEqual(2700);
  expect(wide.range![1]).toBeLessThanOrEqual(2930);
  expect(wide.keyframes.at(-1)!.style.transform).toContain("-400");
  const pin = of("scroll", /#pin/)!;
  expect(pin.pinned![1] - pin.pinned![0]).toBeGreaterThan(1400);
  const tilt = of("pointer", /#tilt/)!;
  expect(tilt.response!.x[12]).toBeCloseTo(30, 0);
  expect(tilt.response!.y[12]).toBeCloseTo(0, 0);
  expect(report.links!.some(({ selector }) => /clock/.test(selector))).toBe(
    false,
  );
  // Following the page is not an animation that plays by itself.
  expect(
    report.tracks.some(
      ({ selector, source }) => /#wide/.test(selector) && source === "script",
    ),
  ).toBe(false);
  expect(
    report.tracks.find(({ selector }) => selector.endsWith("::before")),
  ).toMatchObject({ name: "blink", iterations: null });

  const files = motionFiles(report);
  expect(files["motion.css"]).toContain("animation-timeline: scroll(root)");
  expect(files["scene.html"]).toBeUndefined();
  expect(wide.element.image).toMatch(/^data:image\/jpeg;base64,/);

  const browser = await chromium.launch({ chromiumSandbox: true });
  try {
    const replay = await browser.newPage();
    const errors: string[] = [];
    replay.on("pageerror", (error) => errors.push(error.message));
    await replay.setContent(files["replay.html"]);
    const box = replay.locator(`.linked.${wide.id}`);
    const x = () =>
      box.evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).e);
    expect(await x()).toBeCloseTo(0, 0);
    await replay.locator("#scrub").press("End");
    await expect.poll(x).toBeCloseTo(-400, -1);
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
  }
}, 120_000);

it("waits for the first draw of a scene that loads slowly", async () => {
  const browser = await chromium.launch({ chromiumSandbox: true });
  try {
    const page = await browser.newPage();
    await page.addInitScript(installStage);
    await page.goto("about:blank");
    const drewFirst = await page.evaluate(async () => {
      const gl = document.createElement("canvas").getContext("webgl2")!;
      let drew = false;
      setTimeout(() => {
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        drew = true;
      }, 2500);
      await (
        Reflect.get(window, "__snStage") as unknown as {
          ready(limit: number): Promise<void>;
        }
      ).ready(200);
      return drew;
    });
    expect(drewFirst).toBe(true);
  } finally {
    await browser.close();
  }
}, 30_000);

it("replays a WebGL scene pixel for pixel", async () => {
  const report = await capture(scenePage);
  const { stage } = report;
  expect(stage?.uniforms).toEqual({
    scroll: ["uScroll"],
    pointer: ["uPointer"],
  });
  expect(stage).toMatchObject({ draws: 3, passes: 2, missed: 0, scene: null });
  const files = motionFiles(report);
  // The frames live in scene.html only, and the report still reads back.
  const saved = motionReportSchema.parse(JSON.parse(files["motion.json"]));
  expect(saved).toMatchObject({ stage: { replay: null } });
  expect(files["SCENE.md"]).toContain("uScroll");

  const browser = await chromium.launch({ chromiumSandbox: true });
  try {
    const context = await browser.newContext({ reducedMotion: "reduce" });
    const read = (id: string) =>
      new Promise<number[]>((done) => {
        requestAnimationFrame(() => {
          const canvas = document.getElementById(id) as HTMLCanvasElement;
          const copy = document.createElement("canvas");
          copy.width = 72;
          copy.height = 45;
          const pen = copy.getContext("2d")!;
          pen.drawImage(canvas, 0, 0, 72, 45);
          done(Array.from(pen.getImageData(0, 0, 72, 45).data));
        });
      });
    const replay = await context.newPage();
    const errors: string[] = [];
    replay.on("pageerror", (error) => errors.push(error.message));
    await replay.setContent(files["scene.html"]!);
    await replay.waitForSelector("[data-drawn]");
    await replay.locator("#scroll").press("End");
    await replay.waitForTimeout(200);
    const played = await replay.evaluate(read, "scene");
    expect(errors).toEqual([]);

    // The same moment on the original: the first recorded time, scrolled down.
    const time = await replay.evaluate(async () => {
      const packed = Uint8Array.from(
        atob(
          (document.getElementById("recording") as HTMLTemplateElement).content
            .textContent!,
        ),
        (char) => char.charCodeAt(0),
      );
      const text = await new Response(
        new Blob([packed])
          .stream()
          .pipeThrough(new DecompressionStream("gzip")),
      ).text();
      return Number(/"uTime":\[([\d.]+)/.exec(text)![1]);
    });
    const original = await context.newPage();
    await original.setContent(scenePage);
    const expected = await original.evaluate((seconds) => {
      window.requestAnimationFrame = () => 0;
      (Reflect.get(window, "drawAt") as (s: number, t: number) => void)(
        seconds,
        // The end of a 3600px page in the recorder's 640px window.
        (3600 - 640) / 2700,
      );
      const canvas = document.getElementById("stage") as HTMLCanvasElement;
      const copy = document.createElement("canvas");
      copy.width = 72;
      copy.height = 45;
      const pen = copy.getContext("2d")!;
      pen.drawImage(canvas, 0, 0, 72, 45);
      return Array.from(pen.getImageData(0, 0, 72, 45).data);
    }, time);
    const lit = expected.filter((value, i) => i % 4 === 0 && value > 40).length;
    expect(lit).toBeGreaterThan(200);
    const off =
      expected.reduce(
        (sum, value, i) => sum + Math.abs(value - played[i]!),
        0,
      ) / expected.length;
    expect(off).toBeLessThan(1);
  } finally {
    await browser.close();
  }
}, 120_000);

it("records a late three.js scene and checks every input against its replay", async () => {
  const report = await capture(threePage());
  const { stage } = report;
  expect(stage?.engine).toMatch(/^three\.js r\d+/);
  expect(stage?.scene?.objects.map(({ name }) => name).sort()).toEqual([
    "dragged",
    "idle",
    "scrolled",
  ]);
  expect(
    stage?.interactions?.map(({ input, status }) => [input, status]),
  ).toEqual([
    ["time", "replays"],
    ["scroll", "replays"],
    ["pointer", "replays"],
    ["drag", "replays"],
  ]);
  for (const { before, after } of stage!.interactions!)
    expect(before).not.toBe(after);

  // The HTML and CSS around the scene are in the picture of the page.
  const browser = await chromium.launch({ chromiumSandbox: true });
  try {
    const page = await browser.newPage();
    const heading = await page.evaluate(async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const pen = new OffscreenCanvas(image.width, 110).getContext("2d")!;
      pen.drawImage(image, 0, 0);
      const { data } = pen.getImageData(0, 0, image.width, 110);
      let yellow = 0;
      for (let i = 0; i < data.length; i += 4)
        if (data[i]! > 220 && data[i + 1]! > 160 && data[i + 2]! < 140)
          yellow++;
      return yellow;
    }, stage!.preview!);
    expect(heading).toBeGreaterThan(500);
    await page.setContent(motionFiles(report)["scene.html"]!);
    await page.waitForSelector("[data-drawn]");
    expect(await page.locator(".tried li").count()).toBe(4);
    expect(await page.locator("#preview").isVisible()).toBe(false);
  } finally {
    await browser.close();
  }
}, 180_000);

it("keeps a picture and an explanation when WebGL cannot be opened", async () => {
  const report = await capture(threePage(true));
  const { stage } = report;
  expect(stage).toMatchObject({ refused: true, replay: null });
  expect(report.notes.join(" ")).toContain("WebGL was not available");
  const files = motionFiles(report);
  expect(files["SCENE.md"]).toContain("WebGL was not available");
  const browser = await chromium.launch({ chromiumSandbox: true });
  try {
    const page = await browser.newPage();
    await page.setContent(files["scene.html"]!);
    expect(await page.locator("#preview").isVisible()).toBe(true);
    expect(await page.locator("main").innerText()).toContain(
      "WebGL was not available",
    );
  } finally {
    await browser.close();
  }
  // The rest of the report is still there.
  expect(files["replay.html"]).toBeTruthy();
}, 120_000);
