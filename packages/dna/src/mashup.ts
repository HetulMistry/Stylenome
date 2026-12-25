import {
  accentText,
  shiftedColor,
  contrastWarnings,
} from "@stylenome/intelligence";
export { rotateHue } from "@stylenome/intelligence";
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

function recolor(colors: DnaColor[], accent: string): DnaColor[] {
  const onAccent = accentText(accent);
  return [
    ...colors.filter((c) => c.role !== "accent" && c.role !== "accent-text"),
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
  radius,
  gap,
  duration,
}: {
  name: string;
  sources: Record<Aspect, { name: string; dna: SiteDna }>;
  accent?: string | undefined;
  hueShift?: number | undefined;
  radius?: number | undefined;
  gap?: number | undefined;
  duration?: number | undefined;
}): SiteDna {
  const part = <A extends Aspect>(aspect: A) => sources[aspect].dna[aspect];
  let color = structuredClone(part("color"));
  const shift = (colors: DnaColor[]) =>
    colors.map((c) => ({ ...c, hex: shiftedColor(c.hex, hueShift) }));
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
  const shape = structuredClone(part("shape"));
  if (radius !== undefined) {
    shape.pill = false;
    shape.controlRadius = shape.cardRadius = radius;
    shape.radii = [radius];
  }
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
      // State rules name one source's classes and colors, so they do not transfer.
      delete variant.states;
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
  components.states = [];
  delete components.breakpoints;

  const has = (role: string) => color.colors.find((c) => c.role === role)?.hex;
  const notes = [
    "A mashup has no screenshots of its own.",
    ...contrastWarnings({
      text: has("text"),
      background: has("background"),
      accent: has("accent"),
    }),
  ];
  const layout = sources.spacing.dna;
  return siteDnaSchema.parse({
    ...layout,
    decisions: undefined,
    construction: undefined,
    themes: undefined,
    title: name,
    description: "",
    sourceUrl: "",
    capturedAt: new Date().toISOString(),
    color,
    typography: part("typography"),
    spacing: { ...part("spacing"), gap: gap ?? part("spacing").gap },
    shape,
    components,
    motion:
      duration === undefined
        ? part("motion")
        : { ...part("motion"), durations: [duration] },
    // How it behaves belongs to the motion. Turned off, nothing is left of it.
    experience: duration === 0 ? undefined : sources.motion.dna.experience,
    responsive: part("responsive"),
    voice: { ...part("voice"), headlines: [], actions: [] },
    accessibility: {
      ...sources.color.dna.accessibility,
      contrastChecked: 0,
      contrastFailures: 0,
      audit: undefined,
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
