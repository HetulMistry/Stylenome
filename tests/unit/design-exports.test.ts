import { expect, it } from "vitest";
import {
  cssTokens,
  figmaTokens,
  groupComponents,
  penpotTokens,
  renderDeveloperDocs,
  renderGuidelines,
  semanticTokens,
  storybookFiles,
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

const full = {
  ...dna,
  title: "Fixture | <b>",
  capturedAt: "2026-01-02T00:00:00.000Z",
  components: {
    components: [
      {
        kind: "button",
        count: 3,
        variants: [
          { count: 2, style: { color: "var(--color-accent)" } },
          { count: 1, style: { color: "#000000" } },
        ],
      },
    ],
    states: [],
  },
  color: {
    ...dna.color,
    colors: [
      { role: "background", hex: "#ffffff", uses: 9 },
      { role: "text", hex: "#767676", uses: 7 },
      { role: "muted", hex: "#cccccc", uses: 2 },
      ...dna.color.colors,
    ],
  },
  typography: {
    ...dna.typography,
    families: [{ ...dna.typography.families[0], name: "Work Sans" }],
    mobileScale: [],
    weights: [400],
  },
  spacing: { ...dna.spacing, columns: [], grid: 0, flex: 0, header: null },
  shape: { ...dna.shape, radii: [], depth: "flat", backdropBlur: false },
  motion: {
    ...dna.motion,
    properties: [],
    keyframes: [],
    reducedMotion: false,
  },
  responsive: {
    breakpoints: [640],
    fluidType: false,
    containerQueries: false,
    viewports: [],
  },
  voice: {
    headlines: [],
    actions: [],
    casing: "sentence",
    wordsPerSentence: 0,
    person: "you",
  },
  accessibility: {
    contrastChecked: 10,
    contrastFailures: 2,
    focusStyles: true,
    imagesMissingAlt: 0,
    images: 0,
    landmarks: [],
  },
  variables: {},
  pages: [{ path: "/", title: "", sections: ["Hero"] }],
  coverage: { discovered: 4, scanned: 2, fromSitemap: 0, notes: ["A limit."] },
  screenshots: [],
  provenance: null,
} as unknown as SiteDna;

it("writes token files that Figma and Penpot can import", () => {
  const { light, dark } = figmaTokens(full);
  const modes = [light, dark!].map((text) => JSON.parse(text));
  // Figma skips a variable that one of the files does not have.
  expect(Object.keys(modes[1].color)).toEqual(Object.keys(modes[0].color));
  expect(modes[0].color.accent.$value.hex).toBe("#ff0080");
  expect(modes[1].color.accent.$value.hex).toBe("#ff66b3");
  expect(modes[1].color.text).toEqual(modes[0].color.text);
  expect(modes[0].font.body.$value).toBe("Work Sans");
  expect(modes[0].weight.body).toEqual({ $type: "number", $value: 400 });
  expect(modes[0].duration["1"].$value).toEqual({ value: 0.15, unit: "s" });
  expect(modes[0].shadow ?? modes[0].easing).toBeUndefined();

  const penpot = JSON.parse(penpotTokens(full));
  expect(penpot.$metadata.tokenSetOrder).toEqual(["Base", "Dark"]);
  expect(penpot.Dark.color.accent).toEqual({
    $type: "color",
    $value: "#ff66b3",
  });
  expect(penpot.Base.text.body).toEqual({ $type: "fontSizes", $value: "16px" });
  expect(penpot.Base.shadow["1"].$value).toEqual([
    {
      offsetX: "0",
      offsetY: "8",
      blur: "24",
      spread: "0",
      color: "#00000080",
      inset: false,
    },
  ]);
});

it("writes stories that run on their own", async () => {
  const files = storybookFiles(full);
  expect(files["components.css"]).toContain(".button--2 {");
  const load = (name: string) =>
    import(
      /* @vite-ignore */ `data:text/javascript,${encodeURIComponent(files[name]!.replace(/^import .*$/gm, ""))}`
    );
  const button = await load("Button.stories.js");
  expect(button.default.title).toBe("Components/Button");
  expect(button.Variant2.render()).toContain('class="button--2"');
  const foundations = await load("Foundations.stories.js");
  expect(foundations.Colors.render()).toContain("var(--color-accent)");
  expect(foundations.Typography.render()).toContain("var(--text-body)");
});

it("writes guidelines and developer docs from the evidence", () => {
  const guidelines = renderGuidelines(full);
  // Text from the website must not add markup or break a table.
  expect(guidelines).toContain("# Brand guidelines: Fixture    b ");
  expect(guidelines).toContain("| text | background | 4.54 | Any text |");
  expect(guidelines).toMatch(/\| muted \| background \| 1\.\d+ \| Decoration/);
  expect(guidelines).toContain("Brand images were not collected");
  expect(guidelines).toContain("A limit.");
  const docs = renderDeveloperDocs(full);
  expect(docs).toContain("| `--color-accent` | `#ff0080` | color |");
  expect(docs).toContain("| `--color-accent` | `#ff66b3` |");
  expect(docs).toContain("Measured on 3 elements in 2 variants.");
  expect(docs).toContain("2 of 10 measured text elements were below WCAG AA");
});
