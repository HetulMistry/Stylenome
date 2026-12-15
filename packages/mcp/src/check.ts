import type { SiteDna } from "@stylenome/dna";

export interface Finding {
  line: number;
  property: string;
  value: string;
  problem: string;
}

const hex = (value: string) => {
  const digits = value.slice(1).toLowerCase();
  const full =
    digits.length < 6 ? [...digits].map((d) => d + d).join("") : digits;
  return `#${full.slice(0, 6)}`;
};
const rgbHex = (channels: string[]) =>
  `#${channels
    .map((c) => Math.min(255, Number(c)).toString(16).padStart(2, "0"))
    .join("")}`;
const colorPattern =
  /#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3,4})\b|rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/gi;
const pixels = (value: string) =>
  [...value.matchAll(/(\d*\.?\d+)(px|rem)\b/g)].map(
    ([, amount, unit]) => Number(amount) * (unit === "rem" ? 16 : 1),
  );
const near = (value: number, allowed: number[]) =>
  allowed.some((step) => Math.abs(step - value) <= 0.5);

/**
 * Finds values in CSS that are not part of the design. It reads declarations
 * one by one and does not evaluate variables, calc() or shorthand fonts.
 */
export function checkCss(dna: SiteDna, css: string): Finding[] {
  const colors = new Set(
    [...dna.color.colors, ...(dna.color.dark ?? [])].map((c) => c.hex),
  );
  const sizes = [...dna.typography.scale, ...dna.typography.mobileScale].map(
    (step) => step.size,
  );
  const radii = [
    0,
    ...dna.shape.radii,
    dna.shape.controlRadius,
    dna.shape.cardRadius,
  ];
  const spaces = [0, 1, dna.spacing.gap, dna.spacing.sectionPadding].concat(
    dna.spacing.scale,
  );
  const fonts = dna.typography.families.flatMap((family) => [
    family.name.toLowerCase(),
    ...family.stack
      .split(",")
      .map((name) => name.trim().replace(/["']/g, "").toLowerCase()),
  ]);
  const findings: Finding[] = [];
  // Comments are blanked, keeping line numbers.
  const source = css.replace(/\/\*[\s\S]*?\*\//g, (comment) =>
    comment.replace(/[^\n]/g, " "),
  );
  for (const match of source.matchAll(
    /(?<![\w-])([a-z-]+)\s*:\s*([^;{}]+)(?=[;}]|$)/gi,
  )) {
    const property = match[1]!.toLowerCase();
    const value = match[2]!.trim();
    // Custom properties are where the tokens themselves get declared.
    if (property.startsWith("--")) continue;
    const line = source.slice(0, match.index).split("\n").length;
    const report = (found: string, problem: string) =>
      findings.push({ line, property, value: found, problem });
    for (const color of value.matchAll(colorPattern)) {
      const resolved = color[1]
        ? rgbHex([color[1], color[2]!, color[3]!])
        : hex(color[0]);
      if (!colors.has(resolved))
        report(color[0], "Color is not in the palette.");
    }
    if (property === "font-family" && !value.includes("var(")) {
      const first = value.split(",")[0]!.replace(/["']/g, "").trim();
      if (!/^(inherit|initial|unset)$/i.test(first))
        if (!fonts.includes(first.toLowerCase()))
          report(first, "Font is not one of the design's families.");
    }
    const [allowed, what] =
      property === "font-size"
        ? [sizes, "type scale"]
        : /^border(-[a-z]+)*-radius$/.test(property)
          ? [dna.shape.pill ? [...radii, 999, 9999] : radii, "radius set"]
          : /^(margin|padding|gap|row-gap|column-gap)(-[a-z]+)*$/.test(property)
            ? [spaces, "spacing scale"]
            : [null, ""];
    if (allowed && !/(clamp|calc|min|max)\(/.test(value))
      for (const size of pixels(value))
        if (!near(size, allowed))
          report(`${size}px`, `Value is not in the ${what}.`);
  }
  return findings;
}
