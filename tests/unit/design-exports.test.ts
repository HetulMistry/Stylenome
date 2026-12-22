import { expect, it } from "vitest";
import {
  cssTokens,
  groupComponents,
  semanticTokens,
  tailwindTokens,
  type CapturedElement,
  type SiteDna,
} from "../../packages/dna/src/index.js";
import { brandKit } from "../../apps/api/src/brand-kit.js";

const dna = {
  sourceUrl: "https://fixture.example/",
  color: {
    colors: [{ role: "accent", hex: "#ff0080" }],
    dark: [{ role: "accent", hex: "#ff66b3" }],
  },
  typography: {
    families: [{ role: "body", stack: "'Work Sans', sans-serif" }],
    scale: [
      {
        role: "body",
        size: 16,
        weight: 400,
        lineHeight: 1.5,
        letterSpacing: "-0.5px",
      },
    ],
  },
  spacing: {
    base: 4,
    scale: [4, 8],
    gap: 12,
    sectionPadding: 64,
    containerWidth: null,
  },
  shape: {
    pill: true,
    controlRadius: 999,
    cardRadius: 12,
    shadows: [
      "rgba(0, 0, 0, 0.5) 0px 8px 24px 0px",
      // Cut in half by an older scan.
      "rgba(0, 0, 0, 0.1) 0px 1px 2px 0px, rgba(0, 0",
    ],
  },
  motion: { durations: [150, 300], easings: ["ease", "steps(3)"] },
} as SiteDna;

it("exports DTCG values and matching safe CSS", () => {
  const { json, css } = semanticTokens(dna);
  const tokens = JSON.parse(json);
  expect(tokens.color.accent.$value.components).toEqual([1, 0, 128 / 255]);
  expect(tokens.font.body.$value).toEqual(["Work Sans", "sans-serif"]);
  expect(tokens.text.body).toEqual({
    $type: "dimension",
    $value: { value: 16, unit: "px" },
  });
  expect(tokens.weight.body.$type).toBe("fontWeight");
  expect(tokens.leading.body.$value).toBe(1.5);
  expect(tokens.space["section-padding"].$value.value).toBe(64);
  for (const declaration of [
    "--color-accent: #ff0080",
    "--tracking-body: -0.5px",
    "--space-section-padding: 64px",
    '--font-body: "Work Sans", sans-serif',
  ])
    expect(css).toContain(declaration);
  expect(tokens.radius.control.$value.value).toBe(9999);
  expect(tokens.shadow["1"].$value).toMatchObject({
    color: { alpha: 0.5, hex: "#000000" },
    offsetY: { value: 8, unit: "px" },
    blur: { value: 24, unit: "px" },
  });
  expect(css).toContain("--shadow-2: rgba(0, 0, 0, 0.1) 0px 1px 2px 0px;");
  expect(tokens.duration["1"].$value).toEqual({ value: 150, unit: "ms" });
  expect(tokens.easing["1"].$value).toEqual([0.25, 0.1, 0.25, 1]);
  // The format has no steps(). The CSS keeps it.
  expect(tokens.easing["2"]).toBeUndefined();
  expect(css).toContain("--easing-2: steps(3);");
  expect(tokens["color-dark"].accent.$value.hex).toBe("#ff66b3");
  const unsafe = structuredClone(dna);
  unsafe.typography.families[0]!.stack = "a; } body { display:none";
  expect(semanticTokens(unsafe).css).not.toContain("display");
});

it("gives every format the same values under valid names", () => {
  const lines = cssTokens(dna).split("\n");
  for (const line of lines) expect(semanticTokens(dna).css).toContain(line);
  const theme = tailwindTokens(dna);
  for (const declaration of [
    "--text-body--line-height: 1.5;",
    "--text-body--font-weight: 400;",
    "--text-body--letter-spacing: -0.5px;",
    "--spacing-step-1: 4px;",
    "--spacing-section-padding: 64px;",
    "--default-transition-duration: 150ms;",
    "--radius-control: 9999px;",
    "--color-accent: #ff66b3;",
  ])
    expect(theme).toContain(declaration);
  // Tailwind's own p-1 must keep working.
  expect(theme).not.toMatch(/--spacing-\d/);
});

it("groups identical buttons but keeps padding and state differences", () => {
  const button = {
    kind: "button",
    padding: [8, 8, 8, 8],
    background: "",
    color: "",
    shadow: "",
    fontSize: 14,
    fontWeight: 400,
    radius: 4,
    textTransform: "none",
    height: 40,
  } as CapturedElement;
  const groups = groupComponents(
    [
      button,
      button,
      { ...button, padding: [4, 4, 4, 4] },
      {
        ...button,
        states: [
          {
            state: "hover",
            selector: ".cta:hover",
            declarations: "opacity: 0.7",
          },
        ],
      },
    ],
    [],
  );
  expect(groups[0]?.variants.map((v) => v.count)).toEqual([2, 1, 1]);
  expect(groups[0]?.variants[2]?.states?.[0]?.selector).toBe(".cta:hover");
});

it("never reads paths from an untrusted manifest and keeps missing sources", async () => {
  const asset = {
    kind: "logo" as const,
    page: "/about",
    url: "https://fixture.example/mark",
    alt: "",
    width: 30,
    height: 30,
  };
  const files: string[] = [];
  const kit = await brandKit(
    {
      ...dna,
      brand: {
        assets: [
          { ...asset, file: "../item.json" },
          { ...asset, file: "brand-123456789012345678901234.png" },
        ],
      },
    },
    async (file) => {
      files.push(file);
      return null;
    },
  );
  expect(files).toEqual(["brand-123456789012345678901234.png"]);
  expect(kit.toString()).toContain("https://fixture.example/about");
  expect(kit.toString()).not.toContain("../item.json");
});
