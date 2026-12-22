import { chroma, contrast } from "./analyze.js";
import type { SiteDna } from "./model.js";

export interface Principle {
  name: string;
  rule: string;
  evidence: string;
}

/** Infers the design and UX ideas behind the measurements. */
export function principles(dna: SiteDna) {
  if (dna.construction) {
    const design: Principle[] = [];
    const ux: Principle[] = [];
    for (const section of dna.construction.sections) {
      const group = [
        "components",
        "responsive",
        "voice",
        "accessibility",
        "pages",
        "motion",
      ].includes(section.domain)
        ? ux
        : design;
      group.push({
        name: section.name,
        rule: section.rule,
        evidence:
          section.evidence.join(", ") +
          " (" +
          section.confidence +
          " confidence)",
      });
    }
    return { summary: dna.construction.summary, design, ux };
  }
  const { color, typography, spacing, shape, motion, responsive, voice } = dna;
  const background =
    color.colors.find((c) => c.role === "background")?.hex ?? "#ffffff";
  const dark = contrast(background, "#ffffff") > 8;
  const hues = color.colors.filter((c) => chroma(c.hex) > 0.25).length;
  const h1 = typography.scale.find((s) => s.role === "h1")?.size;
  const body = typography.scale.find((s) => s.role === "body")?.size ?? 16;
  const ratio = h1 ? h1 / body : 1;
  const airy = spacing.sectionPadding >= 72;
  const compact = body <= 14 && spacing.sectionPadding < 48;
  const heading = typography.families.find((f) => f.role === "heading");
  const serif =
    heading !== undefined &&
    /(^|, )serif$|georgia|playfair|tiempos|garamond/i.test(heading.stack);

  const adjectives = [
    dark ? "dark" : "light",
    hues <= 2 ? "restrained" : hues <= 5 ? "colorful in places" : "expressive",
    airy ? "spacious" : compact ? "dense" : "balanced",
    shape.pill || shape.controlRadius >= 16
      ? "soft-edged"
      : shape.controlRadius <= 3
        ? "sharp-edged"
        : "gently rounded",
    serif ? "editorial" : "product-like",
  ];

  const design: Principle[] = [
    {
      name: hues <= 2 ? "Color is a signal" : "Color carries identity",
      rule:
        hues <= 2
          ? "Keep surfaces and text neutral. Spend the accent only on primary actions, links and selection."
          : "Use several hues with clear jobs. Keep long reading areas neutral so the color stays meaningful.",
      evidence: `${hues} saturated colors among ${color.colors.length} measured.`,
    },
    {
      name: ratio >= 3 ? "Display-led hierarchy" : "Quiet hierarchy",
      rule:
        ratio >= 3
          ? "Lead each view with one very large headline, then drop straight to calm body text."
          : "Build hierarchy with modest size steps, weight and color instead of huge headlines.",
      evidence: h1
        ? `Headline ${h1}px against ${body}px body text (${ratio.toFixed(1)}×).`
        : `Body text is ${body}px.`,
    },
    {
      name: airy
        ? "Generous rhythm"
        : compact
          ? "Information density"
          : "Even rhythm",
      rule: airy
        ? "Give each idea its own section with large vertical space. Fewer things per screen."
        : compact
          ? "Favor visible information over whitespace. Keep rows tight and aligned."
          : "Separate sections clearly without letting the page feel empty.",
      evidence: `Base unit ${spacing.base}px, typical section padding ${spacing.sectionPadding}px.`,
    },
    {
      name: {
        flat: "Flat composition",
        borders: "Hairline structure",
        shadows: "Layered depth",
        "borders-and-shadows": "Framed depth",
      }[shape.depth],
      rule: {
        flat: "Group with space and background tone. Avoid borders and shadows.",
        borders: "Separate regions with thin borders. Avoid drop shadows.",
        shadows: "Lift interactive and grouped content with soft shadows.",
        "borders-and-shadows":
          "Outline containers with thin borders and add shadow only where something floats.",
      }[shape.depth],
      evidence: `${shape.shadows.length} shadow ${shape.shadows.length === 1 ? "recipe" : "recipes"}, ${shape.pill ? "pill-shaped controls" : `control radius ${shape.controlRadius}px`}.`,
    },
  ];

  const wide = responsive.viewports[0];
  const narrow = responsive.viewports.at(-1);
  const buttons =
    dna.components.components.find((c) => c.kind === "button")?.count ?? 0;
  const ux: Principle[] = [
    {
      name: "Actions are easy to find",
      rule: "Style one primary button consistently and keep secondary actions visibly quieter.",
      evidence: `${buttons} button-like controls measured.`,
    },
    {
      name: "Navigation adapts to width",
      rule:
        narrow && wide && narrow.navLinks < wide.navLinks
          ? "Show links inline on wide screens and collapse them behind a menu control on small ones."
          : "Keep the same small set of navigation links reachable at every width.",
      evidence:
        narrow && wide
          ? `${wide.navLinks} header links at ${wide.width}px, ${narrow.navLinks} at ${narrow.width}px.`
          : "No viewports measured.",
    },
    {
      name: "Feedback is immediate",
      rule: motion.durations.length
        ? `Animate state changes briefly (${motion.durations.join(", ")}ms) so controls feel responsive without delaying anyone.`
        : "Change state instantly, without decorative transitions.",
      evidence: `${dna.components.states.length} hover, focus, active and disabled rules found.`,
    },
    {
      name: voice.person === "you" ? "Speaks to the reader" : "Plain voice",
      rule: `Write in ${voice.casing} case${voice.wordsPerSentence ? `, around ${voice.wordsPerSentence} words per sentence` : ""}${voice.person === "you" ? ", addressing the reader as you" : voice.person === "we" ? ", speaking as we" : ""}. Label buttons with a short verb phrase.`,
      evidence: `${voice.headlines.length} headlines and ${voice.actions.length} action labels sampled.`,
    },
  ];

  return {
    summary: `A ${adjectives.join(", ")} interface.`,
    design,
    ux,
  };
}
