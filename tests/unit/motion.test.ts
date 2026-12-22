import { expect, it } from "vitest";
import {
  animate,
  buildMotion,
  cubicBezier,
  delay,
  par,
  renderReplay,
  seq,
  simplify,
} from "../../packages/motion/src/index.js";
import type { RawCapture } from "../../packages/motion/src/index.js";

const ramp = (to: number) => animate(100, (progress) => progress * to);

it("composes animations in sequence and in parallel", () => {
  const chain = seq(ramp(1), delay(50, ramp(2)));
  expect(chain.duration).toBe(250);
  expect([50, 120, 200, 250].map(chain.frame)).toEqual([0.5, 0, 1, 2]);
  const both = par([ramp(1), delay(100, ramp(2))]);
  expect(both.duration).toBe(200);
  expect(both.frame(150)).toEqual([1, 1]);
  expect(cubicBezier(0.42, 0, 0.58, 1)(0.5)).toBeCloseTo(0.5, 3);
});

it("keeps only the frames that carry information", () => {
  const at = (offset: number, x: number) => ({
    offset,
    style: { transform: `translateX(${x}px)` },
  });
  expect(
    simplify([at(0, 0), at(0.25, 25), at(0.5, 50), at(0.75, 50), at(1, 50)]),
  ).toEqual([at(0, 0), at(0.5, 50), at(1, 50)]);
});

it("reads a scripted element that is removed while it moves", () => {
  const { tracks } = buildMotion({
    sourceUrl: "https://example.com/",
    title: "",
    libraries: [],
    notes: [],
    phases: [
      {
        page: "/",
        trigger: "load",
        control: null,
        capture: {
          scrollLinked: 0,
          elements: {
            0: {
              selector: "div",
              tag: "div",
              text: "",
              width: 1,
              height: 1,
              style: {},
            },
          },
          records: [
            {
              source: "script",
              name: null,
              element: 0,
              duration: 300,
              delay: 0,
              iterations: 1,
              direction: "normal",
              easing: "linear",
              keyframes: [
                { offset: 0, style: { opacity: "0", color: "red" } },
                { offset: 0.5, style: { opacity: "1", color: "red" } },
                { offset: 1, style: { opacity: "", color: "" } },
              ],
            },
          ],
        },
      },
    ],
  });
  expect(tracks[0]?.keyframes).toEqual([
    { offset: 0, style: { opacity: "0" } },
    { offset: 0.5, style: { opacity: "1" } },
  ]);
});

const hostile = '</style><script>alert(1)</script>"} body { x:url(//evil) ';
const capture: RawCapture = {
  scrollLinked: 0,
  elements: {
    0: {
      selector: `div${hostile}`,
      tag: "div",
      text: hostile,
      width: 100,
      height: 40,
      style: { "font-family": hostile, color: "red" },
    },
  },
  records: [
    {
      source: "css-animation",
      name: hostile,
      element: 0,
      duration: 300,
      delay: 0,
      iterations: 1,
      direction: "normal",
      easing: hostile,
      keyframes: [
        { offset: 0, style: { filter: "url(https://evil.example/a.svg#x)" } },
        { offset: 1, style: { opacity: "1", "x}y": "1" } },
      ],
    },
  ],
};

it("writes nothing from the scanned site that could run or fetch", () => {
  const report = buildMotion({
    sourceUrl: "https://example.com/",
    title: hostile,
    libraries: [],
    notes: [],
    phases: [{ page: "/", trigger: "click", control: hostile, capture }],
  });
  const html = renderReplay(report);
  expect(html).toContain("View CSS");
  expect(html).toContain("data-play");
  expect(html).toContain("preview-sn-1");
  expect(html).toContain("data-sn-toggle");
  expect(html).toContain("transition-delay: 0s !important");
  // Exactly the one script that Stylenome writes itself.
  expect(html.match(/<script/g)).toHaveLength(1);
  expect(html.match(/<\/style>/g)).toHaveLength(1);
  const styles = html
    .slice(html.indexOf("<style>"), html.indexOf("</style>"))
    // Comments are inert, so only the rules matter.
    .replace(/\/\*[\s\S]*?\*\//g, "");
  expect(styles).not.toMatch(/url\s*\(|evil|body \{ x/);
  expect(html).not.toContain("<script>alert");
});
