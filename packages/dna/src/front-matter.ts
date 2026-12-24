import type { SiteDna } from "./model.js";

const text = (value: string) =>
  JSON.stringify(value.replace(/[\x00-\x1f<>\x60\u2028\u2029]/g, " ").trim());
const key = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "base";

/**
 * The tokens in the YAML form of Google's open DESIGN.md format, so tools that
 * read it can use this file too. The rest of the file stays Markdown.
 */
export function frontMatter(dna: SiteDna) {
  const lines = [
    "---",
    "version: alpha",
    `name: ${text(dna.title || "Design")}`,
  ];
  const group = (name: string, entries: [string, string][]) => {
    // A name can come up twice. The first one is the most used.
    const unique = [...new Map([...entries].reverse()).entries()].reverse();
    if (unique.length)
      lines.push(
        `${name}:`,
        ...unique.map(([entry, value]) => `  ${entry}: ${value}`),
      );
  };
  group(
    "colors",
    dna.color.colors
      .filter(({ role }) => role !== "other")
      .map(({ role, hex }) => [role, text(hex)]),
  );
  const family = (role: string) =>
    dna.typography.families.find((entry) => entry.role === role)?.name;
  const steps = new Map(
    [...dna.typography.scale]
      .reverse()
      .map((step) => [key(step.role), step] as const),
  );
  if (steps.size) lines.push("typography:");
  for (const [name, step] of [...steps].reverse()) {
    const face =
      (/^h\d|display|heading|title/.test(name) && family("heading")) ||
      family("body");
    lines.push(
      `  ${name}:`,
      ...(face ? [`    fontFamily: ${text(face)}`] : []),
      `    fontSize: ${step.size}px`,
      `    fontWeight: ${step.weight}`,
      ...(step.lineHeight ? [`    lineHeight: ${step.lineHeight}`] : []),
      ...(/^-?[\d.]+(px|em|rem)$/.test(step.letterSpacing)
        ? [`    letterSpacing: ${step.letterSpacing}`]
        : []),
    );
  }
  group("rounded", [
    ["control", dna.shape.pill ? "9999px" : `${dna.shape.controlRadius}px`],
    ["card", `${dna.shape.cardRadius}px`],
  ]);
  group(
    "spacing",
    dna.spacing.scale.map((step, i) => [`step-${i + 1}`, `${step}px`]),
  );
  const easing = dna.motion.easings[0];
  if (dna.motion.durations.length) {
    lines.push("motion:");
    for (const [i, duration] of dna.motion.durations.slice(0, 4).entries())
      lines.push(
        `  ${i ? `step-${i + 1}` : "default"}:`,
        `    duration: ${duration}ms`,
        ...(easing ? [`    timingFunction: ${text(easing)}`] : []),
      );
  }
  return [...lines, "---"].join("\n");
}
