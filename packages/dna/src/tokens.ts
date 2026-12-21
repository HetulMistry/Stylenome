import type { SiteDna } from "./model.js";

// Keep the two file formats in lockstep, including names for repeated roles.
export function semanticTokens(dna: SiteDna) {
  const groups: Record<string, Record<string, unknown>> = {};
  const css: string[] = [];
  function add(
    group: string,
    key: string,
    type: string,
    value: unknown,
    literal: string,
  ) {
    const entries = (groups[group] ??= {});
    let name = key;
    for (let n = 2; Object.hasOwn(entries, name); n++) name = key + "-" + n;
    entries[name] = { $type: type, $value: value };
    css.push("  --" + group + "-" + name + ": " + literal + ";");
  }
  const px = (group: string, key: string, value: number) =>
    add(group, key, "dimension", { value, unit: "px" }, value + "px");
  for (const { role, hex } of dna.color.colors) {
    const components = [1, 3, 5].map(
      (i) => parseInt(hex.slice(i, i + 2), 16) / 255,
    );
    add("color", role, "color", { colorSpace: "srgb", components, hex }, hex);
  }
  for (const { role, stack } of dna.typography.families) {
    const names = stack
      .split(",")
      .map((n) => n.trim().replace(/^['"]|['"]$/g, ""))
      .filter((n) => /^[\p{L}\p{N} _.-]+$/u.test(n));
    if (names.length)
      add(
        "font",
        role,
        "fontFamily",
        names,
        names
          .map((n) =>
            /^(serif|sans-serif|monospace|system-ui|cursive|fantasy|ui-\w+)$/.test(
              n,
            )
              ? n
              : JSON.stringify(n),
          )
          .join(", "),
      );
  }
  for (const { role, size, weight, lineHeight, letterSpacing } of dna.typography
    .scale) {
    const key = role.toLowerCase().replace(/[^a-z0-9-]+/g, "-") || "body";
    px("text", key, size);
    add("weight", key, "fontWeight", weight, String(weight));
    if (lineHeight !== null)
      add("leading", key, "number", lineHeight, String(lineHeight));
    if (
      /^-?[\d.]+px$/.test(letterSpacing) &&
      Number.isFinite(parseFloat(letterSpacing))
    )
      px("tracking", key, parseFloat(letterSpacing));
  }
  const { scale, base, gap, sectionPadding, containerWidth } = dna.spacing;
  scale.forEach((v, i) => px("space", String(i + 1), v));
  px("space", "base", base);
  px("space", "gap", gap);
  px("space", "section-padding", sectionPadding);
  if (containerWidth !== null) px("space", "container", containerWidth);
  return {
    json: JSON.stringify(groups, null, 2) + "\n",
    css: [":root {", ...css, "}", ""].join("\n"),
  };
}
