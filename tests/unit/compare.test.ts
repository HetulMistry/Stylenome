import { expect, it } from "vitest";
import {
  analyzeSite,
  colorDistance,
  compareDna,
  readCss,
} from "../../packages/dna/src/index.js";
import { compareScreens } from "../../packages/dna/src/index.js";
import { hideShareToken } from "../../packages/logger/src/index.js";

function design() {
  const dna = analyzeSite({
    sourceUrl: "https://example.com/",
    pages: [
      {
        path: "/",
        captures: [
          {
            title: "Example",
            description: "",
            width: 1440,
            scrollWidth: 1440,
            elements: [],
            navLinks: 0,
            menuButton: false,
            sections: [],
            headlines: [],
            actions: [],
            paragraphs: [],
            images: 0,
            imagesMissingAlt: 0,
            landmarks: [],
            links: [],
            css: "",
          },
        ],
      },
    ],
    css: readCss(""),
    dark: null,
    screenshots: [],
    coverage: { discovered: 3, scanned: 3, fromSitemap: 0, notes: [] },
  });
  dna.color.colors = [
    { hex: "#ffffff", role: "background", uses: 40 },
    { hex: "#253fbd", role: "accent", uses: 12 },
    { hex: "#eeeeee", role: "other", uses: 2 },
  ];
  dna.typography.scale = [
    {
      role: "h1",
      size: 48,
      lineHeight: 1.1,
      weight: 600,
      letterSpacing: "normal",
      transform: "none",
    },
  ];
  dna.components.components = [
    {
      kind: "button",
      count: 5,
      variants: [
        {
          count: 5,
          style: {
            background: "var(--color-accent)",
            padding: "16px 6px",
            "border-radius": "16px",
          },
        },
      ],
    },
  ];
  dna.variables = { "--brand": "#253fbd" };
  return dna;
}

it("compares mobile typography independently using the desktop thresholds", () => {
  const before = design();
  const after = design();
  const heading = before.typography.scale[0]!;
  before.typography.mobileScale = [heading];
  after.typography.mobileScale = [
    {
      ...heading,
      weight: 625,
      lineHeight: 1.15,
      letterSpacing: "0.2px",
      transform: "uppercase",
    },
  ];
  expect(compareDna(before, after).changes).toMatchObject([
    { group: "Mobile font weight", drift: false },
    { group: "Mobile line height", drift: true, before: "1.1", after: "1.15" },
    { group: "Mobile letter spacing", drift: true },
    { group: "Mobile text transform", drift: true },
  ]);
});

it("finds nothing between two equal scans", () => {
  const result = compareDna(design(), design());
  expect(result.changes).toEqual([]);
  expect(result.notes).toEqual([]);
  expect(result.unchanged).toBeGreaterThan(5);
});

it("flags a drifted token with evidence from both scans", () => {
  const after = design();
  after.color.colors[1] = { hex: "#c4452d", role: "accent", uses: 9 };
  after.variables = { "--brand": "#c4452d" };
  const { changes } = compareDna(design(), after);
  expect(changes).toHaveLength(1);
  expect(changes[0]).toMatchObject({
    group: "Color",
    token: "accent",
    kind: "changed",
    before: "#253fbd",
    after: "#c4452d",
    drift: true,
    evidence: {
      before: { uses: 12, seen: ["button background (5)", "--brand"] },
      after: { uses: 9, seen: ["button background (5)", "--brand"] },
    },
  });
});

it("lists small and unassigned differences without flagging them", () => {
  const after = design();
  after.color.colors[1]!.hex = "#263fbd";
  after.color.colors[2]!.hex = "#dddddd";
  after.typography.scale[0]!.size = 48.5;
  const { changes } = compareDna(design(), after);
  expect(changes.map(({ token, kind }) => `${kind} ${token}`).sort()).toEqual([
    "added #dddddd",
    "changed accent",
    "changed h1",
    "removed #eeeeee",
  ]);
  expect(changes.every(({ drift }) => !drift)).toBe(true);
});

it("measures differences and matches only whole values as evidence", () => {
  const before = design();
  const after = design();
  before.shape.controlRadius = 6;
  after.shape.controlRadius = 16;
  after.typography.scale[0]!.lineHeight = 1.15;
  const { changes } = compareDna(before, after);
  const radius = changes.find(({ token }) => token === "control")!;
  expect(radius.difference).toBe("+10px (+167%)");
  // 6px is in "16px" as text, but no component of the earlier scan used it.
  expect(radius.evidence.before?.seen).toEqual([]);
  expect(radius.evidence.after?.seen).toEqual(["button border-radius (5)"]);
  expect(changes.find(({ group }) => group === "Line height")?.drift).toBe(
    true,
  );
  expect(colorDistance("#000000", "#ffffff")).toBeCloseTo(100, 1);
});

it("names a pill instead of measuring its radius", () => {
  const after = design();
  after.shape.controlRadius = 999;
  after.shape.pill = true;
  after.components.components[0]!.variants[0]!.style["border-radius"] =
    "9999px";
  const { changes } = compareDna(design(), after);
  expect(changes.find(({ token }) => token === "control")).toMatchObject({
    after: "999px",
    difference: "Pill shape",
    evidence: { after: { seen: ["button border-radius (5)"] } },
  });
});

it("treats a new dark theme as one change and explains weak comparisons", () => {
  const after = design();
  after.color.dark = [
    { hex: "#111111", role: "background", uses: 1 },
    { hex: "#eeeeee", role: "text", uses: 1 },
  ];
  after.sourceUrl = "https://www.other.example/";
  after.coverage.scanned = 9;
  const { changes, notes } = compareDna(design(), after);
  expect(changes).toMatchObject([
    { token: "palette", kind: "added", before: null, after: "2 colors" },
  ]);
  expect(notes.join(" ")).toContain("different websites");
  expect(notes.join(" ")).toContain("3 pages and the later one 9");
});

it("keeps share tokens out of request logs", () => {
  expect(hideShareToken("/api/v1/share/secret_token/shots/1.jpg?v=1")).toBe(
    "/api/v1/share/[redacted]/shots/1.jpg?v=1",
  );
});

it("finds where two screenshots differ and ignores image noise", () => {
  const shot = (colors: string[]) => {
    const dna = design();
    dna.screenshots = [
      {
        file: "1-1440.jpg",
        path: "/",
        width: 1440,
        blocks: { columns: 2, colors: colors.join("") },
      },
    ];
    return dna;
  };
  const white = "ffffff";
  const before = shot(Array<string>(8).fill(white));
  const after = shot([
    white,
    "fafafa",
    white,
    "ff0000",
    ...Array(4).fill(white),
  ]);
  expect(compareScreens(before, before)[0]).toMatchObject({
    changed: 0,
    regions: [],
  });
  expect(compareScreens(before, after)).toEqual([
    {
      path: "/",
      width: 1440,
      changed: 1 / 8,
      regions: [{ left: 0.5, top: 0.25, width: 0.5, height: 0.25 }],
    },
  ]);
  // A page that lost its lower half changed by that half.
  expect(
    compareScreens(before, shot(Array<string>(4).fill(white)))[0],
  ).toMatchObject({ changed: 0.5, regions: [] });
  // Scans from before pictures were measured say so instead of "no change".
  const old = design();
  old.screenshots = [{ file: "1-1440.jpg", path: "/", width: 1440 }];
  expect(compareDna(old, after)).toMatchObject({
    visual: [],
    notes: [expect.stringContaining("not compared")],
  });
});
