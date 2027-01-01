import { expect, it } from "vitest";
import {
  describeChange,
  describeExperience,
} from "../../packages/core/src/experience.js";
import {
  contrast,
  mashup,
  renderPreview,
  siteDnaSchema,
  type ColorRole,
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
  // Its options and its one script.
  expect(page.match(/<script/g)).toHaveLength(2);
  expect(page.match(/<\/style/g)).toHaveLength(2);
  expect(page).toContain("default-src 'none'");
  expect(page).toContain("@keyframes enter");
  // Without recorded motion nothing hides until it is scrolled into view.
  expect(renderPreview(siteFixture())).not.toContain("reveal:not(.in)");
});

const otherTheme = (page: string) => {
  const [, media, css = ""] =
    /<style id="other-theme" media="([^"]*)">([^<]*)/.exec(page)!;
  return {
    media,
    css,
    color: (role: string) =>
      new RegExp(`--color-${role}: (#[\\da-f]{6})`).exec(css)?.[1] ?? "",
  };
};
const swatch = (role: ColorRole, hex: string) => ({ role, hex, uses: 1 });

it("shows the chosen theme whatever the computer prefers", () => {
  const both = structuredClone(lively);
  both.color.dark = [swatch("background", "#101010")];
  const shown = (theme?: "light" | "dark") =>
    otherTheme(renderPreview(both, { theme })).media;
  expect(shown("dark")).toBe("all");
  expect(shown("light")).toBe("not all");
  expect(shown()).toBe("(prefers-color-scheme: dark)");
  // A palette without a dark surface must not show light panels.
  const { color } = otherTheme(renderPreview(both));
  expect(color("background")).toBe("#101010");
  expect(contrast(color("text"), color("surface"))).toBeGreaterThan(4.5);
});

it.each([
  ["light", "#ffffff", "#444444", "#111111"],
  ["light", "#fff8e7", "#1b1b3a", "#1b1b9a"],
  ["dark", "#0b0b12", "#cccccc", "#ffee88"],
])(
  "works out the missing theme of a %s design on %s",
  (own, background, text, accent) => {
    const site = structuredClone(lively);
    site.color.colors = [
      swatch("background", background),
      swatch("text", text),
      swatch("accent", accent),
    ];
    site.components.components = [
      {
        kind: "card",
        count: 1,
        variants: [{ count: 1, style: { background, color: text } }],
      },
    ];
    const other = otherTheme(renderPreview(site));
    // Without a measured theme the design opens in its own.
    expect(other.media).toBe("not all");
    const ground = other.color("background");
    expect(contrast(ground, own === "light" ? "#ffffff" : "#000000")).toBe(
      Math.max(contrast(ground, "#ffffff"), contrast(ground, "#000000")),
    );
    for (const role of ["text", "muted"])
      expect(contrast(other.color(role), ground)).toBeGreaterThan(4.5);
    expect(
      contrast(other.color("text"), other.color("surface")),
    ).toBeGreaterThan(4.5);
    expect(contrast(other.color("accent"), ground)).toBeGreaterThanOrEqual(3);
    expect(
      contrast(other.color("accent"), other.color("accent-text")),
    ).toBeGreaterThan(4.5);
  },
);

it.each([
  ["hidden", { color: "var(--color-accent-text)" }],
  ["missing", {}],
])("keeps a button label visible when its color is %s", (_, label) => {
  const site = structuredClone(lively);
  site.color.colors = [
    swatch("background", "#0d0f14"),
    swatch("text", "#bfc1c9"),
    swatch("accent", "#ffffff"),
    swatch("accent-text", "#f2f6fa"),
  ];
  site.components.components = [
    {
      kind: "button",
      count: 2,
      variants: [
        { count: 1, style: { background: "var(--color-accent)", ...label } },
        {
          count: 1,
          style: { background: "#11141a", color: "var(--color-text)" },
        },
      ],
    },
  ];
  const page = renderPreview(site);
  // Each recipe keeps its place, so the first cannot recolor the second.
  expect(page).toMatch(
    /\.button \{[^}]*color: #111111;[^}]*\}[^{]*\.button--2 \{[^}]*color: var\(--color-text\)/,
  );
  const { css, color } = otherTheme(page);
  expect(contrast(color("accent"), color("accent-text"))).toBeGreaterThan(4.5);
  expect(css).toContain(".button--2 { background: var(--color-surface);");
});

it("lays the sample page out as each screen was measured", () => {
  const site = structuredClone(lively);
  const view = (width: number, sidePadding: number, menuButton: boolean) => ({
    width,
    headingSize: null,
    bodySize: null,
    sidePadding,
    maxColumns: 2,
    navLinks: 3,
    menuButton,
    horizontalScroll: false,
  });
  site.responsive.breakpoints = [640, 1024];
  site.responsive.viewports = [
    view(1440, 40, false),
    view(768, 28, false),
    view(390, 18, true),
  ];
  const page = renderPreview(site);
  expect(page).toMatch(/max-width: 1024px\) \{\s*:root \{ --edge: 28px/);
  expect(page).toMatch(
    /max-width: 640px\) \{\s*:root \{ --edge: 18px; \}\s*header > nav \{ display: none/,
  );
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
