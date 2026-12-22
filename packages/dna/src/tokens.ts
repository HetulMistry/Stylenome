import { parseColor } from "@stylenome/intelligence";
import { visibleShadow } from "./analyze.js";
import { splitCss } from "./css.js";
import type { SiteDna } from "./model.js";

export interface Token {
  /** The CSS variable, without the dashes. */
  name: string;
  css: string;
  /** Where the value goes in the JSON file, as group and key. */
  path: [group: string, key: string];
  type: string;
  value: unknown;
  /** Only in the token files. DESIGN.md lists these elsewhere. */
  extra?: boolean;
}

const px = (value: number) => ({ value, unit: "px" });
const slug = (value: string) =>
  value.toLowerCase().replace(/[^a-z0-9-]+/g, "-") || "body";
const keyword =
  /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[\w-]+|-apple-system|BlinkMacSystemFont)$/i;

function color(hex: string) {
  const { alpha = 1, hex: solid = hex } = parseColor(hex) ?? {};
  const components = [1, 3, 5].map(
    (at) => parseInt(solid.slice(at, at + 2), 16) / 255,
  );
  return {
    colorSpace: "srgb",
    components,
    ...(alpha < 1 ? { alpha } : {}),
    hex: solid,
  };
}

/** A shadow as the token format describes it. Null when it is unusual CSS. */
function shadow(css: string) {
  const layers = splitCss(css).map((layer) => {
    const paint = /#[\da-f]{3,8}\b|[a-z]+\([^()]*\)/i.exec(layer)?.[0];
    if (!paint || !parseColor(paint)) return null;
    const rest = layer.replace(paint, "").trim().split(/\s+/);
    const inset = rest.includes("inset");
    const sizes = rest.filter((part) => part !== "inset").map(parseFloat);
    if (sizes.length < 2 || sizes.some((size) => !Number.isFinite(size)))
      return null;
    const [offsetX, offsetY, blur = 0, spread = 0] = sizes as [number, number];
    return {
      color: color(paint),
      offsetX: px(offsetX),
      offsetY: px(offsetY),
      blur: px(blur),
      spread: px(spread),
      ...(inset ? { inset } : {}),
    };
  });
  if (!layers.length || layers.includes(null)) return null;
  return layers.length === 1 ? layers[0] : layers;
}

const curves: Record<string, number[]> = {
  linear: [0, 0, 1, 1],
  ease: [0.25, 0.1, 0.25, 1],
  "ease-in": [0.42, 0, 1, 1],
  "ease-out": [0, 0, 0.58, 1],
  "ease-in-out": [0.42, 0, 0.58, 1],
};
function curve(css: string) {
  const points = /^cubic-bezier\(([^()]+)\)$/.exec(css)?.[1];
  return points ? points.split(",").map(Number) : (curves[css] ?? null);
}

/** Every token of a design. All token formats are written from this list. */
export function designTokens(dna: SiteDna): { base: Token[]; dark: Token[] } {
  const palette = (colors: SiteDna["color"]["colors"], group: string) => {
    let others = 0;
    return colors.map(({ role, hex }): Token => {
      const extra = role === "other";
      const key = !extra ? role : ++others > 1 ? `${role}-${others}` : role;
      return {
        name: `color-${key}`,
        css: hex,
        path: [group, key],
        type: "color",
        value: color(hex),
        ...(extra ? { extra } : {}),
      };
    });
  };
  const base = palette(dna.color.colors, "color");
  const add = (
    name: string,
    path: [string, string],
    type: string,
    value: unknown,
    css: string,
    extra?: boolean,
  ) => base.push({ name, css, path, type, value, ...(extra ? { extra } : {}) });
  const size = (name: string, path: [string, string], value: number) =>
    add(name, path, "dimension", px(value), `${value}px`);

  for (const { role, stack } of dna.typography.families) {
    const names = splitCss(stack)
      .map((name) => name.replace(/^['"]|['"]$/g, ""))
      .filter((name) => /^[\p{L}\p{N} _.-]+$/u.test(name));
    if (names.length)
      add(
        `font-${role}`,
        ["font", role],
        "fontFamily",
        names,
        names
          .map((name) => (keyword.test(name) ? name : JSON.stringify(name)))
          .join(", "),
      );
  }
  for (const step of dna.typography.scale) {
    const key = slug(step.role);
    size(`text-${key}`, ["text", key], step.size);
    add(
      `weight-${key}`,
      ["weight", key],
      "fontWeight",
      step.weight,
      String(step.weight),
    );
    if (step.lineHeight !== null)
      add(
        `leading-${key}`,
        ["leading", key],
        "number",
        step.lineHeight,
        String(step.lineHeight),
      );
    if (/^-?[\d.]+px$/.test(step.letterSpacing))
      size(
        `tracking-${key}`,
        ["tracking", key],
        parseFloat(step.letterSpacing),
      );
  }

  const { spacing, shape, motion } = dna;
  spacing.scale.forEach((value, index) =>
    size(`space-${index + 1}`, ["space", String(index + 1)], value),
  );
  size("space-base", ["space", "base"], spacing.base);
  size("space-gap", ["space", "gap"], spacing.gap);
  size(
    "space-section-padding",
    ["space", "section-padding"],
    spacing.sectionPadding,
  );
  if (spacing.containerWidth)
    size("container", ["space", "container"], spacing.containerWidth);
  size(
    "radius-control",
    ["radius", "control"],
    shape.pill ? 9999 : shape.controlRadius,
  );
  size("radius-card", ["radius", "card"], shape.cardRadius);
  // An older scan may hold a shadow that was cut in half.
  shape.shadows
    .map((value) => visibleShadow(value))
    .filter(Boolean)
    .forEach((css, index) =>
      add(
        `shadow-${index + 1}`,
        ["shadow", String(index + 1)],
        "shadow",
        shadow(css),
        css,
      ),
    );
  const numbered = (name: string, index: number) =>
    index ? `${name}-${index + 1}` : name;
  motion.durations.forEach((value, index) =>
    add(
      numbered("duration", index),
      ["duration", String(index + 1)],
      "duration",
      { value, unit: "ms" },
      `${value}ms`,
    ),
  );
  motion.easings.forEach((css, index) =>
    add(
      numbered("easing", index),
      ["easing", String(index + 1)],
      "cubicBezier",
      curve(css),
      css,
    ),
  );
  return { base, dark: palette(dna.color.dark ?? [], "color-dark") };
}

const line = ({ name, css }: { name: string; css: string }, pad = "  ") =>
  `${pad}--${name}: ${css};`;

function stylesheet(dna: SiteDna, extra: boolean) {
  const { base, dark } = designTokens(dna);
  const shown = (tokens: Token[]) =>
    tokens.filter((token) => extra || !token.extra);
  return [
    ":root {",
    ...shown(base).map((token) => line(token)),
    // Older mashups and their previews read this name.
    ...(dna.provenance ? [`  --gap: ${dna.spacing.gap}px;`] : []),
    ...(dna.construction?.tokens ?? []).map(
      (token) => `  --dna-${token.name}: var(--${token.source});`,
    ),
    "}",
    ...(dark.length
      ? [
          "@media (prefers-color-scheme: dark) {",
          "  :root {",
          ...shown(dark).map((token) => line(token, "    ")),
          "  }",
          "}",
        ]
      : []),
  ].join("\n");
}

/** The tokens as DESIGN.md and the MCP server give them. */
export const cssTokens = (dna: SiteDna) => stylesheet(dna, false);

/** Tailwind v4 theme names, which turn into utilities such as bg-accent. */
export function tailwindTokens(dna: SiteDna) {
  const { base, dark } = designTokens(dna);
  const names: [RegExp, string][] = [
    [/^weight-(.+)$/, "text-$1--font-weight"],
    [/^leading-(.+)$/, "text-$1--line-height"],
    [/^tracking-(.+)$/, "text-$1--letter-spacing"],
    // Plain numbers would replace Tailwind's own p-1, p-2 and so on.
    [/^space-(\d+)$/, "spacing-step-$1"],
    [/^space-(.+)$/, "spacing-$1"],
    [/^container$/, "container-page"],
    [/^duration$/, "default-transition-duration"],
    [/^easing$/, "default-transition-timing-function"],
    [/^easing-(\d+)$/, "ease-$1"],
  ];
  const theme = (tokens: Token[]) =>
    tokens
      .filter(({ name, extra }) => !extra && !/^duration-/.test(name))
      .map((token) => {
        const rule = names.find(([pattern]) => pattern.test(token.name));
        return {
          ...token,
          name: rule ? token.name.replace(rule[0], rule[1]) : token.name,
        };
      });
  return [
    "@theme {",
    ...theme(base).map((token) => line(token)),
    "}",
    ...(dark.length
      ? [
          "@media (prefers-color-scheme: dark) {",
          "  :root {",
          ...theme(dark).map((token) => line(token, "    ")),
          "  }",
          "}",
        ]
      : []),
  ].join("\n");
}

/** The downloads: Design Tokens Community Group JSON and matching CSS. */
export function semanticTokens(dna: SiteDna) {
  const groups: Record<string, Record<string, unknown>> = {};
  const { base, dark } = designTokens(dna);
  for (const { path, type, value } of [...base, ...dark]) {
    if (value === null) continue;
    const [group, key] = path;
    (groups[group] ??= {})[key] = { $type: type, $value: value };
  }
  return {
    json: JSON.stringify(groups, null, 2) + "\n",
    css: stylesheet(dna, true) + "\n",
  };
}
