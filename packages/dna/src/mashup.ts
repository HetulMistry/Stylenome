import { chroma, contrast } from "./analyze.js";
import { siteDnaSchema } from "./model.js";
import type { DnaColor, SiteDna } from "./model.js";

export const aspects = [
  "color",
  "typography",
  "spacing",
  "shape",
  "components",
  "motion",
  "responsive",
  "voice",
] as const;
export type Aspect = (typeof aspects)[number];

/** Rotates a color around the hue wheel, keeping saturation and lightness. */
export function rotateHue(hex: string, degrees: number) {
  const [r, g, b] = [1, 3, 5].map(
    (at) => parseInt(hex.slice(at, at + 2), 16) / 255,
  ) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (!delta) return hex;
  const hue =
    max === r
      ? ((g - b) / delta) % 6
      : max === g
        ? (b - r) / delta + 2
        : (r - g) / delta + 4;
  const next = (((hue * 60 + degrees) % 360) + 360) % 360;
  const x = delta * (1 - Math.abs(((next / 60) % 2) - 1));
  const sector = [
    [delta, x, 0],
    [x, delta, 0],
    [0, delta, x],
    [0, x, delta],
    [x, 0, delta],
    [delta, 0, x],
  ][Math.floor(next / 60)]!;
  return `#${sector
    .map((value) =>
      Math.round((value + min) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function recolor(colors: DnaColor[], accent: string): DnaColor[] {
  const onAccent =
    contrast(accent, "#ffffff") >= contrast(accent, "#111111")
      ? "#ffffff"
      : "#111111";
  return [
    ...colors.filter(
      (c) =>
        c.role !== "accent" && c.role !== "accent-text" && c.hex !== accent,
    ),
    { hex: accent, role: "accent", uses: 0 },
    { hex: onAccent, role: "accent-text", uses: 0 },
  ];
}

/**
 * Builds a new design system by taking each part from a chosen source. An
 * accent or hue shift pushes the result further from its sources.
 */
export function mashup({
  name,
  sources,
  accent,
  hueShift = 0,
}: {
  name: string;
  sources: Record<Aspect, { name: string; dna: SiteDna }>;
  accent?: string | undefined;
  hueShift?: number | undefined;
}): SiteDna {
  const part = <A extends Aspect>(aspect: A) => sources[aspect].dna[aspect];
  let color = structuredClone(part("color"));
  const shift = (colors: DnaColor[]) =>
    colors.map((c) =>
      chroma(c.hex) > 0.15 ? { ...c, hex: rotateHue(c.hex, hueShift) } : c,
    );
  if (hueShift)
    color = {
      gradients: [],
      colors: shift(color.colors),
      dark: color.dark && shift(color.dark),
    };
  if (accent)
    color = {
      gradients: [],
      colors: recolor(color.colors, accent),
      dark: color.dark && recolor(color.dark, accent),
    };

  // Components keep their structure and take corners and depth from "shape".
  const shape = part("shape");
  const components = structuredClone(part("components"));
  const known = new Set<string>(color.colors.map((c) => c.role));
  for (const component of components.components)
    for (const variant of component.variants) {
      const container =
        component.kind === "card" || component.kind === "dialog";
      variant.style["border-radius"] = container
        ? `${shape.cardRadius}px`
        : shape.pill
          ? "9999px"
          : `${shape.controlRadius}px`;
      delete variant.style["box-shadow"];
      if (container && shape.shadows[0] && shape.depth !== "borders")
        variant.style["box-shadow"] = shape.shadows[0];
      for (const [property, value] of Object.entries(variant.style)) {
        if (property === "box-shadow") continue;
        // Colors the new palette does not define fall back to its basics.
        variant.style[property] = value.replace(
          /var\(--color-([\w-]+)\)|#[\da-f]{6}/g,
          (match, role: string | undefined) => {
            if (role && known.has(role)) return match;
            return property === "background"
              ? "var(--color-surface)"
              : "var(--color-text)";
          },
        );
      }
    }
  // State rules name one source's classes and colors, so they do not transfer.
  components.states = [];

  const has = (role: string) => color.colors.find((c) => c.role === role)?.hex;
  const notes = ["A mashup has no screenshots of its own."];
  const text = has("text");
  const background = has("background");
  const chosen = has("accent");
  if (text && background && contrast(text, background) < 4.5)
    notes.push("Text and background fall below AA contrast. Adjust them.");
  if (chosen && background && contrast(chosen, background) < 3)
    notes.push("The accent is faint on the background. Darken or lighten it.");

  const layout = sources.spacing.dna;
  return siteDnaSchema.parse({
    ...layout,
    themes: undefined,
    title: name,
    description: "",
    sourceUrl: "",
    capturedAt: new Date().toISOString(),
    color,
    typography: part("typography"),
    spacing: part("spacing"),
    shape,
    components,
    motion: part("motion"),
    responsive: part("responsive"),
    voice: { ...part("voice"), headlines: [], actions: [] },
    accessibility: {
      ...sources.color.dna.accessibility,
      contrastChecked: 0,
      contrastFailures: 0,
    },
    variables: {},
    pages: layout.pages.map((page) => ({ ...page, title: "" })),
    coverage: { discovered: 0, scanned: 0, fromSitemap: 0, notes },
    screenshots: [],
    provenance: Object.fromEntries(
      aspects.map((aspect) => [aspect, sources[aspect].name]),
    ),
  });
}
