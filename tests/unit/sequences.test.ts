import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import {
  buildMotion,
  motionFiles,
  motionReportSchema,
} from "../../packages/motion/src/index.js";
import type {
  RawRecord,
  RawCapture,
  createSequence,
} from "../../packages/motion/src/index.js";

function effect(
  element: number,
  start: number,
  extra: Partial<RawRecord> = {},
): RawRecord {
  return {
    element,
    start,
    source: "web-animation",
    name: null,
    duration: 300,
    delay: 50,
    iterations: 1,
    direction: "normal",
    easing: "linear",
    keyframes: [
      { offset: 0, style: { opacity: "0" } },
      { offset: 0.6, easing: "ease-out", style: { opacity: "0.8" } },
      { offset: 1, style: { opacity: "1" } },
    ],
    ...extra,
  };
}
function batch(...records: RawRecord[]): RawCapture {
  return {
    records,
    scrollLinked: records.filter((r) => r.linked).length,
    elements: Object.fromEntries(
      [0, 1].map((i) => [
        i,
        {
          selector: "#tile-" + i,
          tag: "div",
          text: "Tile " + i,
          width: 100,
          height: 80,
          x: i * 100,
          y: 0,
          style: {},
        },
      ]),
    ),
  };
}
const report = buildMotion({
  sourceUrl: "https://fixture.test/",
  title: "Cards",
  libraries: [],
  notes: [],
  phases: [
    {
      page: "/",
      trigger: "hover",
      control: "Cards",
      capture: batch(
        effect(0, 0),
        effect(1, 120),
        effect(0, 200, {
          composite: "add",
          duration: 500,
          direction: "alternate",
          iterations: 2,
          keyframes: [
            { offset: 0, style: { "background-color": "red" } },
            { offset: 1, style: { "background-color": "blue" } },
          ],
        }),
      ),
      release: batch(effect(1, 0, { duration: 130, direction: "reverse" })),
    },
    {
      page: "/",
      trigger: "load",
      control: null,
      capture: batch(
        effect(0, 230),
        effect(1, 450),
        effect(1, 0, { linked: true, delay: 0, duration: 1000 }),
      ),
    },
  ],
});

it("keeps distinct occurrences, timing, release targets and scroll progress", () => {
  if (report.schemaVersion !== "2") throw Error("missing sequences");
  const [hover, load, scroll] = report.scenes;
  expect(hover!.targets.map((t) => t.x)).toEqual([0, 100]);
  expect(hover!.enter.map((c) => [c.track, c.target, c.start])).toEqual([
    ["sn-1", 0, 0],
    ["sn-1", 1, 120],
    ["sn-2", 0, 200],
  ]);
  expect(hover!.exit[0]).toMatchObject({ target: 1, start: 0 });
  expect(load!.enter.map((c) => c.start)).toEqual([0, 220]);
  expect(scroll).toMatchObject({ trigger: "scroll", linked: true });
  expect(
    motionReportSchema.parse({ ...report, schemaVersion: "1" }),
  ).not.toHaveProperty("scenes");
  expect(motionFiles(report)["MOTION.md"]).toContain("exit +0ms");
});

it("runs the exported sequence player without the app, including reverse, pause and reduced motion", () => {
  const files = motionFiles(report);
  const animations: {
    currentTime: number | null;
    options: KeyframeAnimationOptions;
    frames: Keyframe[];
  }[] = [];
  const element = {
    animate(frames: Keyframe[], options: KeyframeAnimationOptions) {
      const animation = {
        frames,
        options,
        currentTime: null as number | null,
        pause() {},
        cancel() {
          this.currentTime = null;
        },
      };
      animations.push(animation);
      return animation;
    },
  } as unknown as Element;
  const media = { matches: false };
  let tick: FrameRequestCallback | undefined;
  const context = {
    window: {} as { StylenomeSequence?: typeof createSequence },
    IntersectionObserver: class {},
    document: {
      documentElement: { classList: { add() {} } },
      querySelectorAll: () => [],
      addEventListener() {},
    },
    matchMedia: () => media,
    performance: { now: () => 0 },
    requestAnimationFrame: (fn: FrameRequestCallback) => {
      tick = fn;
      return 1;
    },
    cancelAnimationFrame: () => {
      tick = undefined;
    },
  };
  runInNewContext(files["motion.js"], context, { timeout: 1000 });
  const create = context.window.StylenomeSequence!;
  const sequence = create(report, 0, [element, element]);
  expect(sequence.skipped).toBe(0);
  expect(sequence.duration).toBe(1250);
  expect(animations[2]!.options).toMatchObject({
    direction: "alternate",
    iterations: 2,
    composite: "add",
  });
  expect(animations[2]!.frames[1]).toMatchObject({ backgroundColor: "blue" });
  expect(animations[0]!.frames[1]).toMatchObject({
    offset: 0.6,
    easing: "ease-out",
  });
  sequence.seek(300);
  expect(animations.map((a) => a.currentTime)).toEqual([300, 180, 100]);
  sequence.seek(100);
  expect(animations.map((a) => a.currentTime)).toEqual([100, 0, 0]);
  sequence.play(false, undefined, () => 0.5);
  tick!(100);
  expect(sequence.time).toBe(150);
  sequence.pause();
  expect(tick).toBeUndefined();
  media.matches = true;
  sequence.play(true);
  expect(sequence.time).toBe(0);
  sequence.play();
  expect(sequence.time).toBe(1250);
  sequence.dispose();
  expect(animations.every((a) => a.currentTime === null)).toBe(true);
  expect(create(report, 0, [element, element], true).duration).toBe(180);
});

it("mounts the offline replay and switches between entry, exit and scroll progress", () => {
  const html = motionFiles(report)["replay.html"];
  const script = html.match(/<script>([\s\S]+?)<\/script>/)![1]!;
  const data = html
    .match(/<template id="capture">([\s\S]+?)<\/template>/)![1]!
    .replace(/&#(\d+);/g, (_, code: string) =>
      String.fromCharCode(Number(code)),
    );
  class NodeStub {
    selectedIndex = 0;
    value = "1";
    textContent = "";
    content = { textContent: data };
    style = { setProperty() {} };
    clientWidth = 800;
    clientHeight = 400;
    children: NodeStub[] = [];
    onchange?: () => void;
    oninput?: () => void;
    onclick?: () => void;
    onpointerenter?: () => void;
    onpointerleave?: () => void;
    onwheel?: (event: { deltaY: number; preventDefault: () => void }) => void;
    add() {}
    append(...nodes: NodeStub[]) {
      this.children.push(...nodes);
    }
    replaceChildren(...nodes: NodeStub[]) {
      this.children = nodes;
    }
    addEventListener() {}
    setAttribute() {}
    removeAttribute() {}
    contains() {
      return false;
    }
    animate() {
      return { pause() {}, cancel() {}, currentTime: 0 };
    }
  }
  const nodes = new Map<string, NodeStub>();
  const get = (id: string) => {
    if (!nodes.has(id)) nodes.set(id, new NodeStub());
    return nodes.get(id)!;
  };
  const context = {
    window: {},
    document: {
      documentElement: { classList: { add() {} } },
      getElementById: get,
      createElement: () => new NodeStub(),
      querySelectorAll: () => [],
      addEventListener() {},
      getAnimations: () => [],
    },
    Option: class {},
    IntersectionObserver: class {},
    ResizeObserver: class {
      observe() {}
    },
    matchMedia: () => ({ matches: true }),
    performance: { now: () => 0 },
  };
  runInNewContext(script, context, { timeout: 1000 });
  expect(get("board").children).toHaveLength(2);
  expect(get("lanes").children).toHaveLength(3);
  get("trigger").onpointerenter!();
  expect(get("seek").value).toBe("1250");
  get("trigger").onpointerleave!();
  expect(get("phase").textContent).toMatch(/^Exit/);
  expect(get("seek").value).toBe("180");
  get("sequence").selectedIndex = 2;
  get("sequence").onchange!();
  get("scene").onwheel!({ deltaY: 400, preventDefault() {} });
  expect(get("seek").value).toBe("400");
  get("seek").value = "100";
  get("seek").oninput!();
  expect(get("clock").textContent).toBe("100 / 1000 ms");
});
