import { contrast } from "./analyze.js";
import { principles } from "./principles.js";
import { componentCss } from "./render.js";
import {
  auditReport,
  layoutReport,
  list,
  oneLine,
  origin,
  scaleTable,
  table,
} from "./reports.js";
import { designTokens } from "./tokens.js";
import type { SiteDna } from "./model.js";

const code = (value: string) => `\`${oneLine(value)}\``;
const join = (parts: (string | false | null)[]) =>
  parts.filter(Boolean).join("\n\n");

/** Color pairs the roles are meant for, with the contrast they reach. */
function pairings({ color }: SiteDna) {
  const hex = (role: string) =>
    color.colors.find((item) => item.role === role)?.hex;
  const pairs = [
    ["text", "background"],
    ["text", "surface"],
    ["muted", "background"],
    ["muted", "surface"],
    ["accent", "background"],
    ["accent-text", "accent"],
  ] as const;
  return pairs.flatMap(([text, background]) => {
    const [front, back] = [hex(text), hex(background)];
    if (!front || !back) return [];
    const ratio = contrast(front, back);
    return [
      {
        text,
        background,
        ratio: ratio.toFixed(2),
        use:
          ratio >= 4.5
            ? "Any text"
            : ratio >= 3
              ? "Large text and icons only"
              : "Decoration only",
      },
    ];
  });
}

const roleUse: Record<string, string> = {
  background: "Page background",
  surface: "Cards, panels and other raised areas",
  text: "Headings and body text",
  muted: "Secondary text",
  accent: "Primary actions, links and selection",
  "accent-text": "Text on the accent color",
  "accent-alt": "Secondary emphasis",
  border: "Dividers and outlines",
};

/**
 * Brand guidelines for people. Every rule names the measurement it rests on,
 * and gaps in the evidence are listed instead of filled in.
 */
export function renderGuidelines(dna: SiteDna) {
  const { color, typography, spacing, shape, voice, motion } = dna;
  const { summary, design, ux } = principles(dna);
  const assets = dna.brand?.assets ?? [];
  const rules = (items: typeof design) =>
    items
      .map(
        ({ name, rule, evidence }) =>
          `### ${oneLine(name)}\n\n${oneLine(rule)}\n\n_Evidence: ${oneLine(evidence)}_`,
      )
      .join("\n\n");
  const named = color.colors.filter(({ role }) => role !== "other");
  const missing = [
    !dna.brand && "Brand images were not collected in this scan.",
    dna.brand &&
      !assets.some(({ kind }) => kind === "logo") &&
      "No logo found.",
    !voice.headlines.length && "No headlines were found to judge the voice by.",
    !motion.durations.length && "No transitions were measured.",
    ...dna.coverage.notes,
  ].filter((note) => typeof note === "string");
  return (
    join([
      `# Brand guidelines: ${oneLine(dna.title)}`,
      `> ${oneLine(summary)}`,
      `${origin(dna)} These guidelines describe what the website does today. They are not official guidance from its owner. Confirm the rights to logos, fonts and images before using them.`,
      `## Principles\n\n${rules(design)}`,
      join([
        "## Logo and imagery",
        assets.length
          ? table(
              ["Kind", "Description", "Size", "Found on", "Source"],
              assets
                .slice(0, 20)
                .map((asset) => [
                  asset.kind,
                  oneLine(asset.alt) || "—",
                  `${Math.round(asset.width)} × ${Math.round(asset.height)}px`,
                  code(asset.page),
                  asset.url ? oneLine(asset.url) : "Inline drawing",
                ]),
            )
          : "No brand images are recorded.",
        "Clear space and minimum size cannot be measured from a website. Agree on them with the brand owner.",
      ]),
      join([
        "## Color",
        table(
          ["Role", "Value", "Use for", "Elements measured"],
          named.map(({ role, hex, uses }) => [
            role,
            hex,
            roleUse[role] ?? "—",
            uses || "—",
          ]),
        ),
        "### Approved pairs",
        "The ratio is computed from the values above. WCAG AA asks for 4.5 for normal text and 3 for large text.",
        table(
          ["Text", "On", "Contrast", "Use for"],
          pairings(dna).map((pair) => [
            pair.text,
            pair.background,
            pair.ratio,
            pair.use,
          ]),
        ),
        color.dark && "The website also has a dark theme with its own values.",
      ]),
      join([
        "## Typography",
        list(
          typography.families.map(
            ({ role, name }) => `**${role}**: ${oneLine(name)}`,
          ),
        ),
        scaleTable(typography.scale),
      ]),
      `## Space and shape\n\n${list(
        [
          `Build spacing from ${spacing.base}px. Common steps are ${spacing.scale.join(", ")}px.`,
          spacing.sectionPadding
            ? `Give sections ${spacing.sectionPadding}px above and below.`
            : "",
          `Controls ${shape.pill ? "are pill shaped" : `have a ${shape.controlRadius}px radius`} and cards a ${shape.cardRadius}px radius.`,
          `Depth comes from ${shape.depth.replace(/-/g, " ")}.`,
        ].filter(Boolean),
      )}`,
      join([
        "## Voice",
        list(
          [
            `Casing: ${voice.casing}.`,
            `Point of view: ${voice.person}.`,
            voice.wordsPerSentence
              ? `About ${voice.wordsPerSentence} words per sentence.`
              : "",
          ].filter(Boolean),
        ),
        voice.headlines.length > 0 &&
          `Headlines seen on the website:\n\n${list(voice.headlines.slice(0, 6).map((text) => `"${oneLine(text)}"`))}`,
        voice.actions.length > 0 &&
          `Action labels seen on the website:\n\n${list(voice.actions.slice(0, 6).map((text) => `"${oneLine(text)}"`))}`,
      ]),
      `## Experience\n\n${rules(ux)}`,
      `## Gaps in the evidence\n\n${list(missing.length ? missing.map(oneLine) : ["None recorded."])}`,
    ]) + "\n"
  );
}

/** Developer documentation: names, values and where each one was measured. */
export function renderDeveloperDocs(dna: SiteDna) {
  const { base, dark } = designTokens(dna);
  const { responsive, accessibility: a11y, motion } = dna;
  const audit = auditReport(dna);
  const groups = [...new Set(base.map(({ path }) => path[0]))];
  return (
    join([
      `# Developer guide: ${oneLine(dna.title)}`,
      origin(dna),
      `## Set up

1. Download \`tokens.css\` and import it once, before your own styles.
2. Use the variables below. Do not repeat their values in components.
3. For design tools and build steps, use \`tokens.json\`, the Figma and Penpot files or the Storybook stories instead.

\`\`\`css
@import "./tokens.css";

.button {${base.some(({ name }) => name === "color-accent-text") ? "\n  color: var(--color-accent-text);" : ""}
  background: var(--color-accent);
  border-radius: var(--radius-control);
}
\`\`\``,
      `## Tokens\n\n${groups
        .map(
          (group) =>
            `### ${group}\n\n${table(
              ["Variable", "Value", "Type"],
              base
                .filter(({ path }) => path[0] === group)
                .map(({ name, css, type }) => [
                  code(`--${name}`),
                  code(css),
                  type,
                ]),
            )}`,
        )
        .join("\n\n")}`,
      dark.length > 0 &&
        `### Dark theme\n\n\`tokens.css\` applies these through \`prefers-color-scheme\`.\n\n${table(
          ["Variable", "Dark value"],
          dark.map(({ name, css }) => [code(`--${name}`), code(css)]),
        )}`,
      `## Components\n\n${
        dna.components.components
          .map(
            (item) =>
              `### ${item.kind}\n\nMeasured on ${item.count} ${item.count === 1 ? "element" : "elements"} in ${item.variants.length} ${item.variants.length === 1 ? "variant" : "variants"}.\n\n\`\`\`css\n${componentCss(item)}\n\`\`\``,
          )
          .join("\n\n") || "No distinct components were detected."
      }`,
      join([
        "## Layout",
        responsive.breakpoints.length
          ? `Breakpoints: ${responsive.breakpoints.join(", ")}px.`
          : "No width breakpoints were readable.",
        layoutReport(dna),
      ]),
      `## Motion\n\n${list([
        motion.durations.length
          ? `Durations: ${motion.durations.join(", ")}ms.`
          : "No transitions measured.",
        motion.reducedMotion
          ? "The website has rules for reduced motion. Keep them."
          : "The website has no rules for reduced motion. Add them.",
      ])}`,
      join([
        "## Accessibility",
        list([
          `${a11y.contrastFailures} of ${a11y.contrastChecked} measured text elements were below WCAG AA. Meet AA in your build.`,
          a11y.focusStyles
            ? "The website styles focus."
            : "No focus styling was found. Add a visible focus ring.",
        ]),
        audit,
      ]),
      dna.pages.length > 0 &&
        `## Pages measured\n\n${table(
          ["Page", "Sections"],
          dna.pages
            .slice(0, 40)
            .map(({ path, sections }) => [
              code(path),
              sections.map(oneLine).join(", ") || "Single view",
            ]),
        )}${dna.pages.length > 40 ? `\n\n${dna.pages.length - 40} more pages are in DESIGN.md.` : ""}`,
      dna.coverage.notes.length > 0 &&
        `## Limits\n\n${list(dna.coverage.notes.map(oneLine))}`,
    ]) + "\n"
  );
}
