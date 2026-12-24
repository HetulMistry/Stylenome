import { expect, it } from "vitest";
import {
  describeChange,
  describeExperience,
} from "../../packages/core/src/experience.js";
import {
  mashup,
  renderPreview,
  siteDnaSchema,
} from "../../packages/dna/src/index.js";
import { frontMatter } from "../../packages/dna/src/front-matter.js";
import { resolveVariables } from "../../packages/dna/src/css.js";
import { buildMotion } from "../../packages/motion/src/index.js";
import type { MotionReport } from "../../packages/motion/src/index.js";
import { siteFixture } from "../site-fixture.js";

const element = {
  tag: "h2",
  text: "",
  width: 400,
  height: 80,
  style: {},
};
const track = (change: Partial<MotionReport["tracks"][number]>) => ({
  id: "sn-1",
  page: "/",
  trigger: "scroll" as const,
  source: "script" as const,
  name: null,
  control: null,
  selector: "h2",
  element,
  uses: 1,
  duration: 600,
  delay: 0,
  iterations: 1,
  direction: "normal",
  easing: "ease-out",
  keyframes: [
    { offset: 0, style: { opacity: "0", transform: "translateY(24px)" } },
    { offset: 1, style: { opacity: "1", transform: "none" } },
  ],
  ...change,
});

it("says a change in words, from functions and matrices alike", () => {
  expect(
    describeChange(
      { opacity: "0", transform: "translateY(24px)" },
      { opacity: "1", transform: "none" },
    ),
  ).toBe("fades in, rises 24px");
  expect(
    describeChange(
      { transform: "matrix(1, 0, 0, 1, 0, 0)" },
      { transform: "matrix(1.5, 0, 0, 1.5, 40, 0)" },
    ),
  ).toBe("slides 40px right, grows from 1 to 1.5");
  expect(describeChange({ opacity: "1" }, { opacity: "1" })).toBe("");
});

const still = buildMotion({
  sourceUrl: "https://example.com/",
  title: "",
  libraries: [],
  notes: [],
  phases: [],
});

it("tells a scene that never loaded from one that cannot be replayed", () => {
  const note = (kind: string) =>
    buildMotion({
      sourceUrl: "https://example.com/",
      title: "",
      libraries: [],
      notes: [],
      phases: [],
      stage: {
        page: "/",
        engine: null,
        canvases: [{ kind, width: 9, height: 9, position: "static" }],
        draws: 0,
        triangles: 0,
        passes: 0,
        uniforms: {},
        scene: null,
        replay: null,
        missed: 0,
      },
    }).notes.join();
  expect(note("webgl2")).toContain("had not drawn anything");
  expect(note("webgl")).toContain("without WebGL 2");
});

it("describes how a site behaves, and says so when it is still", () => {
  expect(describeExperience(still)).toMatchObject({
    character: "The site is mostly still.",
    moments: [],
    timing: null,
    scene: null,
  });
  const experience = describeExperience({
    ...still,
    tracks: [
      track({}),
      track({ id: "sn-2" }),
      track({ id: "sn-3", iterations: null, trigger: "load" }),
    ],
  } as MotionReport);
  expect(experience.character).toContain("keeps something moving while idle");
  expect(experience.counts).toMatchObject({ entrances: 1, reveals: 2 });
  // The same effect is said once, and a loop does not set the pace.
  expect(experience.moments.map(({ ref }) => ref)).toEqual(["sn-3", "sn-1"]);
  expect(experience.moments[1]!.what).toBe(
    "the heading fades in, rises 24px over 600ms with ease-out",
  );
});

const lively = siteDnaSchema.parse({
  ...siteFixture(),
  experience: describeExperience({
    ...still,
    tracks: [track({})],
  } as MotionReport),
});

it("previews a design as a page that cannot load or run foreign code", () => {
  const hostile = structuredClone(lively);
  hostile.title = "</title><script>alert(1)</script>";
  hostile.components.components = [
    {
      kind: "button",
      variants: [
        {
          count: 1,
          style: { background: "red</style><script>alert(2)</script>" },
        },
      ],
    },
  ] as unknown as typeof hostile.components.components;
  const page = renderPreview(hostile);
  expect(page.match(/<script/g)).toHaveLength(1);
  expect(page.match(/<\/style/g)).toHaveLength(1);
  expect(page).toContain("default-src 'none'");
  expect(page).toContain("@keyframes enter");
  // Without recorded motion nothing hides until it is scrolled into view.
  expect(renderPreview(siteFixture())).not.toContain("reveal:not(.in)");
});

it("shows the chosen theme whatever the computer prefers", () => {
  const { dark } = siteFixture().color;
  const both = structuredClone(lively);
  both.color.dark = dark ?? both.color.colors;
  expect(renderPreview(both, { theme: "dark" })).toContain("@media all");
  expect(renderPreview(both, { theme: "light" })).toContain("@media not all");
  expect(renderPreview(both)).toContain("prefers-color-scheme: dark");
  // A palette without a dark surface must not show light panels.
  both.color.dark = [{ hex: "#101010", role: "background", uses: 1 }];
  const page = renderPreview(both, { theme: "dark" });
  expect(page).toContain("--color-surface: color-mix(");
  expect(page).not.toContain("prefers-color-scheme: dark");
});

it("takes the behavior of a mix from its motion source", () => {
  const a = { name: "A", dna: siteFixture() };
  const b = { name: "B", dna: lively };
  const mix = (duration?: number) =>
    mashup({
      name: "Mix",
      sources: {
        color: a,
        typography: a,
        spacing: a,
        shape: a,
        components: a,
        motion: b,
        responsive: a,
        voice: a,
      },
      hueShift: 0,
      duration,
    });
  expect(mix().experience).toEqual(lively.experience);
  expect(mix(0).experience).toBeUndefined();
});

it("writes front matter that a page title cannot break out of", () => {
  const dna = { ...siteFixture(), title: 'A"\n---\n# <b>Injected' };
  const text = frontMatter(dna);
  expect(text.match(/^---$/gm)).toHaveLength(2);
  expect(text).not.toMatch(/^# /m);
  expect(text).toMatch(/^colors:\n {2}\w[\w-]*: "#[\da-f]{6}"$/m);
});

it("keeps words apart when minified CSS puts variables together", () => {
  expect(
    resolveVariables("0 0 0 var(--w)var(--c)", {
      "--w": "2px",
      "--c": "currentcolor",
    }),
  ).toBe("0 0 0 2px currentcolor");
  expect(resolveVariables("rgb(var(--c)/50%)", { "--c": "1 2 3" })).toBe(
    "rgb(1 2 3/50%)",
  );
});
