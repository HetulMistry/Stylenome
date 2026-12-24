import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium } from "@playwright/test";
import { expect, it } from "vitest";
import { captureMotion } from "../../packages/core/src/motion.js";
import {
  installRecorder,
  motionFiles,
  type Recorder,
} from "../../packages/motion/src/index.js";

it("uses one clock reading for simultaneous pending transitions", async () => {
  const browser = await chromium.launch({ chromiumSandbox: true });
  try {
    const fixture = await browser.newPage();
    await fixture.setContent(
      '<div style="transition: opacity 400ms, transform 400ms"></div>',
    );
    await fixture.evaluate(installRecorder);
    const records = await fixture.evaluate(() => {
      // Make the cost of inspecting each property deterministic.
      let now = 100;
      performance.now = () => ++now;
      const box = document.querySelector("div")!;
      void box.offsetWidth;
      box.style.opacity = "0";
      box.style.transform = "translateY(40px)";
      return (Reflect.get(window, "__snMotion") as Recorder).take().records;
    });
    expect(records).toHaveLength(2);
    expect(records[0]!.start).toBe(records[1]!.start);
  } finally {
    await browser.close();
  }
});

const page = `<!doctype html>
<html lang="en"><head><title>Moving fixture</title><style>
body { font: 16px Arial, sans-serif; margin: 0; }
h1 { animation: rise 600ms ease-out 100ms both; }
@keyframes rise { from { opacity: 0; transform: translateY(24px); } to { opacity: 1; transform: none; } }
.spin { width: 40px; height: 40px; background: #294dc4; animation: spin 2s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.button { background: #294dc4; color: #fff; border: 0; padding: 12px 24px; transition: background-color 150ms ease; }
.button:hover { background: #1f3a9a; }
.button span { display:inline-block; transition:transform 160ms ease; }
.button:hover span { transform:translateX(8px); transition:transform 320ms 75ms ease; }
.button:focus-visible { outline: 3px solid #ff8800; }
.spacer { height: 1600px; }
.reveal { width: 300px; height: 100px; background: #18243a; color: #fff; opacity: 0; transform: translateY(40px); transition: opacity 400ms ease, transform 400ms ease; }
.reveal.in { opacity: 1; transform: none; }
#panel { display: none; padding: 16px; background: #eee; }
#panel.open { display: block; animation: rise 200ms ease both; }
#scripted { width: 80px; height: 80px; background: #0a7; }
</style></head><body>
<h1>Moving parts</h1>
<div class="spin"></div>
<button class="button" id="more" aria-expanded="false" aria-controls="panel"><span>Show details</span></button>
<div id="panel">Hidden details</div>
<div class="spacer"></div>
<div class="reveal">Appears on scroll</div>
<div id="scripted">Script</div>
<a href="/gone">A link that is not clicked</a>
<form action="/send"><button>Send</button></form>
<div class="spacer"></div>
<script>
new IntersectionObserver((entries, observer) => entries.forEach((e) => e.isIntersecting && e.target.classList.add("in")), { threshold: 0.5 }).observe(document.querySelector(".reveal"));
const button = document.getElementById("more");
button.addEventListener("click", () => {
  const open = document.getElementById("panel").classList.toggle("open");
  button.setAttribute("aria-expanded", String(open));
});
const box = document.getElementById("scripted");
new IntersectionObserver((entries, observer) => entries.forEach((entry) => {
  if (!entry.isIntersecting) return;
  observer.disconnect();
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / 300);
    box.style.transform = "translateX(" + 120 * t + "px)";
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
})).observe(box);
</script></body></html>`;

it("records load, scroll, hover, focus and click motion and replays it", async () => {
  const requested: string[] = [];
  const server = createServer((request, response) => {
    requested.push(request.url ?? "/");
    if (request.url !== "/") return void response.writeHead(404).end();
    response.writeHead(200, { "content-type": "text/html" }).end(page);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  try {
    const report = await captureMotion({
      url: "http://site.example/",
      resolve: async (url) => {
        if (new URL(url).hostname !== "site.example")
          throw new Error("Blocked.");
        return { address: "127.0.0.1", port };
      },
    });
    const of = (trigger: string, selector: RegExp) =>
      report.tracks.find(
        (track) => track.trigger === trigger && selector.test(track.selector),
      );

    const heading = of("load", /h1/)!;
    expect(heading).toMatchObject({
      source: "css-animation",
      name: "rise",
      duration: 600,
      delay: 100,
    });
    expect(heading.keyframes[0]!.style.opacity).toBe("0");
    expect(of("load", /spin/)?.iterations).toBeNull();

    const reveal = of("scroll", /reveal/)!;
    expect(reveal.source).toBe("css-transition");
    expect(reveal.duration).toBe(400);
    expect(Object.keys(reveal.keyframes[0]!.style).sort()).toEqual([
      "opacity",
      "transform",
    ]);
    const scripted = of("scroll", /#scripted/)!;
    expect(scripted.source).toBe("script");
    expect(scripted.keyframes.at(-1)!.style.transform).toContain("120");

    expect(of("hover", /^#more$/)?.keyframes.at(-1)!.style).toMatchObject({
      "background-color": "rgb(31, 58, 154)",
    });
    expect(of("focus", /#more/)).toBeDefined();
    expect(of("click", /#panel/)?.control).toBe("Show details");
    expect(requested).not.toContain("/gone");
    expect(requested.join()).not.toContain("/send");

    const files = motionFiles(report);
    expect(files["motion.css"]).toContain("@keyframes sn-");
    expect(files["MOTION.md"]).toContain("## On scroll");

    // The replay must really play, not only be written.
    const browser = await chromium.launch({ chromiumSandbox: true });
    try {
      const replay = await browser.newPage();
      const errors: string[] = [];
      replay.on("pageerror", (error) => errors.push(error.message));
      await replay.setContent(files["replay.html"]);
      expect(errors).toEqual([]);

      if (report.schemaVersion !== "2") throw Error("missing sequences");
      const sequenceIndex = report.scenes.findIndex(
        (scene) =>
          scene.trigger === "hover" && scene.control === "Show details",
      );
      const scene = report.scenes[sequenceIndex]!;
      expect(scene.targets.some((t) => t.parent !== null)).toBe(true);
      expect(scene.exit.length).toBeGreaterThan(0);
      await replay.selectOption("#sequence", String(sequenceIndex));
      expect(await replay.locator("#board div div").count()).toBeGreaterThan(0);
      await replay.locator("#trigger").hover();
      await expect
        .poll(() => replay.locator("#seek").inputValue())
        .not.toBe("0");
      await replay.locator("#restart").hover();
      await expect
        .poll(() => replay.locator("#phase").innerText())
        .toContain("Exit");
      // Home only counts as input once the exit has moved the slider.
      await expect
        .poll(() => replay.locator("#seek").inputValue())
        .not.toBe("0");
      await replay.locator("#seek").press("Home");
      expect(await replay.locator("#seek").inputValue()).toBe("0");
      expect(errors).toEqual([]);

      const card = replay
        .locator("figure")
        .filter({ has: replay.locator("#el-" + heading.id) });
      await card.getByText("View CSS").click();
      expect(await card.locator("pre").textContent()).toContain(
        "@keyframes " + heading.id,
      );
      await card
        .getByRole("button", { name: "Replay " + heading.id, exact: true })
        .click();
      expect(
        await card
          .locator(".preview")
          .evaluate((el) => getComputedStyle(el).animationName),
      ).toBe("preview-" + heading.id);
      await replay.emulateMedia({ reducedMotion: "reduce" });
      expect(await card.locator("[data-play]").isVisible()).toBe(false);
      expect(
        await card
          .locator(".preview")
          .evaluate((el) => getComputedStyle(el).animationDuration),
      ).toBe("0s");
      await replay.emulateMedia({ reducedMotion: "no-preference" });

      const panel = of("click", /#panel/)!;
      const stand = replay.locator(`#el-${panel.id}`);
      await expect.poll(() => stand.isVisible()).toBe(false);
      await replay.locator(`[data-sn-toggle="#el-${panel.id}"]`).click();
      await expect.poll(() => stand.isVisible()).toBe(true);

      const button = of("hover", /^#more$/)!;
      const hovered = replay.locator(`#el-${button.id}`);
      await hovered.hover();
      await expect
        .poll(() =>
          hovered.evaluate((e) => getComputedStyle(e).backgroundColor),
        )
        .toBe("rgb(31, 58, 154)");
    } finally {
      await browser.close();
    }
  } finally {
    server.close();
  }
}, 120_000);
