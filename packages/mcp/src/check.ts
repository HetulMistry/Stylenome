import { componentCss, designTokens, tailwindTokens } from "@stylenome/dna";
import type { SiteDna } from "@stylenome/dna";
import { parseColor } from "@stylenome/intelligence";

export interface Finding {
  line: number;
  property: string;
  value: string;
  problem: string;
}

// The names people write by hand. Rarer ones are not checked.
const named: Record<string, string> = {
  black: "#000000",
  white: "#ffffff",
  red: "#ff0000",
  green: "#008000",
  blue: "#0000ff",
  yellow: "#ffff00",
  orange: "#ffa500",
  purple: "#800080",
  pink: "#ffc0cb",
  brown: "#a52a2a",
  gray: "#808080",
  grey: "#808080",
  silver: "#c0c0c0",
  gold: "#ffd700",
  navy: "#000080",
  teal: "#008080",
  cyan: "#00ffff",
  aqua: "#00ffff",
  magenta: "#ff00ff",
  fuchsia: "#ff00ff",
  lime: "#00ff00",
  maroon: "#800000",
  olive: "#808000",
  indigo: "#4b0082",
  violet: "#ee82ee",
  crimson: "#dc143c",
  tomato: "#ff6347",
  coral: "#ff7f50",
  salmon: "#fa8072",
  lightgray: "#d3d3d3",
  lightgrey: "#d3d3d3",
  darkgray: "#a9a9a9",
  darkgrey: "#a9a9a9",
};
const colorPattern = new RegExp(
  `#[\\da-f]{3,8}\\b|\\b(?:rgba?|hsla?|oklab|oklch|lab|lch|color)\\([^()]*\\)|(?<![\\w-])(?:${Object.keys(named).join("|")})(?![\\w-])`,
  "gi",
);
const painted = /color|background|border|outline|shadow|fill|stroke|decoration/;
const families =
  /^(color|font|text|weight|leading|tracking|space|spacing|radius|shadow|duration|easing|ease)-/;

const channels = (hex: string) =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
/** The largest difference in one channel. */
const apart = (a: string, b: string) => {
  const other = channels(b);
  return Math.max(...channels(a).map((c, i) => Math.abs(c - other[i]!)));
};

/** Colors in a value, as written and as sRGB hex. */
const colorsIn = (property: string, value: string) =>
  painted.test(property) || property.startsWith("--")
    ? [...value.matchAll(colorPattern)].flatMap(([written]) => {
        const color = parseColor(named[written.toLowerCase()] ?? written);
        return color && color.alpha > 0 ? [{ written, hex: color.hex }] : [];
      })
    : [];
const pixels = (value: string) =>
  [...value.matchAll(/(?<![\d.])(\d+(?:\.\d+)?|\.\d+)(px|rem)\b/g)].map(
    ([, amount, unit]) => Number(amount) * (unit === "rem" ? 16 : 1),
  );

/** Which measured scale a property has to follow. */
function scaleOf(property: string) {
  if (property === "font-size") return "text";
  if (/^border(-[a-z]+)*-radius$/.test(property)) return "radius";
  if (/^(margin|padding|gap|row-gap|column-gap)(-[a-z]+)*$/.test(property))
    return "space";
  return null;
}
const scaleNames = {
  text: "type scale",
  radius: "radius set",
  space: "spacing scale",
};

/** Splits `font` into its size and its families. */
const shorthand = (value: string) =>
  /(?:^|\s)([\d.]+(?:px|rem|em|%))(?:\s*\/\s*\S+)?\s+(\S.*)$/.exec(value);

function* declarations(css: string) {
  // Blanked with the same length, so that line numbers stay right.
  const source = css.replace(
    /\/\*[\s\S]*?(?:\*\/|$)|url\([^)]*\)?/gi,
    (found) => found.replace(/[^\n]/g, " "),
  );
  let line = 1;
  let counted = 0;
  for (const match of source.matchAll(
    /(?<![\w-])([a-z-][\w-]*)\s*:([^;{}]*)([;{}]|$)/gi,
  )) {
    // A selector such as a:hover, or a media query.
    if (match[3] === "{") continue;
    for (; counted < match.index; counted++)
      if (source[counted] === "\n") line++;
    yield {
      line,
      property: match[1]!.startsWith("--")
        ? match[1]!
        : match[1]!.toLowerCase(),
      value: match[2]!.replace(/!\s*important\s*$/i, "").trim(),
    };
  }
}

/** Everything that the design file itself uses. */
function allowed(dna: SiteDna) {
  const { base, dark } = designTokens(dna);
  const tokens = [...base, ...dark];
  const colors = new Map<string, string>();
  const sizes = {
    text: new Map<number, string>(),
    radius: new Map([[0, ""]]),
    space: new Map([
      [0, ""],
      [1, ""],
    ]),
  };
  for (const { name, css, type, extra } of tokens) {
    // Extra tokens are not in the CSS that the reader was given.
    if (type === "color" && !colors.has(css))
      colors.set(css, extra ? "" : name);
    const scale = /^(text|radius|space)-/.exec(name)?.[1] as
      keyof typeof sizes | undefined;
    if (scale)
      for (const size of pixels(css))
        if (!sizes[scale].has(size)) sizes[scale].set(size, name);
  }
  const keep = (map: Map<number, string>, size: number) =>
    map.has(size) || map.set(size, "");
  for (const step of dna.typography.mobileScale) keep(sizes.text, step.size);
  for (const radius of [
    ...dna.shape.radii,
    dna.shape.controlRadius,
    dna.shape.cardRadius,
    ...(dna.shape.pill ? [999, 9999] : []),
  ])
    keep(sizes.radius, radius);

  const recipes = [
    ...dna.components.components.map(componentCss),
    ...dna.components.states.map(({ declarations }) => `{${declarations}}`),
  ].join("\n");
  const paint = [
    ...dna.color.gradients,
    ...dna.shape.shadows,
    ...(dna.themes?.pages ?? []).flatMap(({ variants }) =>
      variants.flatMap((theme) => theme.colors.map(({ hex }) => hex)),
    ),
  ];
  for (const { property, value } of [
    ...declarations(recipes),
    ...paint.map((value) => ({ property: "background", value })),
  ]) {
    for (const { hex } of colorsIn(property, value))
      if (!colors.has(hex)) colors.set(hex, "");
    const scale = scaleOf(property);
    if (scale) for (const size of pixels(value)) keep(sizes[scale], size);
  }
  const fonts = dna.typography.families.flatMap(({ name, stack }) =>
    [name, ...stack.split(",")].map((font) => bare(font)),
  );
  const names = new Set(tokens.map(({ name }) => name));
  for (const [, name] of tailwindTokens(dna).matchAll(/^ +--([\w-]+):/gm))
    names.add(name!);
  for (const { name } of dna.construction?.tokens ?? []) names.add(name);
  // Older scans kept the source's own variables in some states.
  for (const [, name] of recipes.matchAll(/var\(\s*--([\w-]+)/g))
    names.add(name!);
  return { colors, sizes, fonts, names };
}

const bare = (font: string) => font.trim().replace(/["']/g, "").toLowerCase();

/** The entry closest to a value, written as a hint. */
function nearest<T extends string | number>(
  entries: Map<T, string>,
  distance: (entry: T) => number,
  write: (entry: T) => string,
) {
  let best: T | undefined;
  let least = Infinity;
  for (const entry of entries.keys()) {
    const gap = distance(entry);
    if (gap < least) [best, least] = [entry, gap];
  }
  if (best === undefined) return { least, hint: "" };
  const name = entries.get(best);
  return {
    least,
    hint: ` Closest: ${name ? `var(--${name}), ` : ""}${write(best)}.`,
  };
}

/**
 * Finds values in CSS that are not part of the design. It reads declarations
 * one by one and does not evaluate variables or calculations.
 */
export function checkCss(dna: SiteDna, css: string): Finding[] {
  const design = allowed(dna);
  const findings: Finding[] = [];
  const all = [...declarations(css)];
  const own = new Set(
    all.flatMap(({ property }) =>
      property.startsWith("--") ? [property.slice(2)] : [],
    ),
  );
  for (const { line, property, value } of all) {
    const report = (found: string, problem: string) =>
      findings.push({ line, property, value: found, problem });
    for (const [, name] of value.matchAll(/var\(\s*--([\w-]+)/g))
      if (families.test(name!) && !design.names.has(name!) && !own.has(name!))
        report(`--${name}`, "The design has no token with this name.");
    // Custom properties are where the tokens themselves get declared.
    if (property.startsWith("--")) continue;

    for (const { written, hex } of colorsIn(property, value)) {
      const { least, hint } = nearest(
        design.colors,
        (color) => apart(color, hex),
        String,
      );
      // Rounding in a color conversion is not a different color.
      if (least > 3)
        report(
          written,
          // A far-off color has no useful neighbor.
          `Color is not in the palette.${least <= 48 ? hint : ""}`,
        );
    }

    const font = property === "font" ? shorthand(value) : null;
    const stack = property === "font-family" ? value : font?.[2];
    if (stack && !stack.includes("var(")) {
      const first = stack.split(",")[0]!.replace(/["']/g, "").trim();
      if (
        !/^(inherit|initial|unset|revert)$/i.test(first) &&
        !design.fonts.includes(bare(first))
      )
        report(first, "Font is not one of the design's families.");
    }

    const scale = font ? "text" : scaleOf(property);
    const sized = font ? font[1]! : value;
    if (!scale || /\b(clamp|calc|min|max)\(/.test(sized)) continue;
    for (const size of pixels(sized)) {
      const { least, hint } = nearest(
        design.sizes[scale],
        (step) => Math.abs(step - size),
        (step) => `${step}px`,
      );
      if (least > 0.5)
        report(`${size}px`, `Value is not in the ${scaleNames[scale]}.${hint}`);
    }
  }
  return findings;
}
