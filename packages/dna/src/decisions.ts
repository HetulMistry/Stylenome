import { normalizeColor } from "@stylenome/intelligence";
import type { PageSample } from "./analyze.js";
import type { DnaColor, SiteDna } from "./model.js";

export function inferDecisions(
  samples: PageSample[],
  colors: DnaColor[],
  { gap, sectionPadding }: SiteDna["spacing"],
  { depth, shadows }: SiteDna["shape"],
  viewports: SiteDna["responsive"]["viewports"],
) {
  const principles: NonNullable<SiteDna["decisions"]>["principles"] = [];
  const accent = colors.find((color) => color.role === "accent")?.hex;
  if (accent) {
    const counts = samples.map(
      ({ captures }) =>
        captures[0]?.elements.filter(
          (e) =>
            e.kind === "button" &&
            e.labelled !== false &&
            e.background &&
            normalizeColor(e.background) === accent,
        ).length ?? 0,
    );
    const pages = counts.filter(Boolean).length;
    const buttons = counts.reduce((sum, count) => sum + count, 0);
    if (buttons >= 2) {
      const scope =
        pages === 1
          ? "on this page"
          : pages === samples.length
            ? "across the sampled pages"
            : "within the matching layouts";
      principles.push({
        name: "Button fills",
        trigger: "Adding another action beside an existing button.",
        decision: `Reuse --color-accent (${accent}) ${scope}.`,
        reason:
          "Readers can recognize the next action by its color as they scan.",
        tradeoff:
          "Actions sharing this fill need another cue, such as placement, to distinguish priority.",
        evidence: [
          `color.colors · accent ${accent}`,
          `${buttons} labelled buttons across ${pages} of ${samples.length} sampled pages`,
          ...counts
            .flatMap((count, i) =>
              count ? [`pages[${i}] · ${count} matching`] : [],
            )
            .slice(0, 4),
        ],
      });
    }
  }

  if (depth === "borders" && !shadows.length)
    principles.push({
      name: "Edges without elevation",
      trigger: "Separating adjacent surfaces.",
      decision: "Use a stroke and leave out the drop shadow.",
      reason:
        "A line marks where one surface ends without lifting it above its neighbor.",
      tradeoff:
        "Overlapping surfaces need a separate cue to show which one sits on top.",
      evidence: ["shape.depth · borders", "shape.shadows · 0 recorded shadows"],
    });

  const wide = viewports[0];
  const narrow = viewports.at(-1);
  if (
    wide?.headingSize &&
    narrow?.headingSize &&
    wide.width >= 768 &&
    narrow.width < 600 &&
    narrow.headingSize < wide.headingSize &&
    wide.bodySize &&
    narrow.headingSize > wide.bodySize &&
    viewports.every(
      (v, i) =>
        v.bodySize === wide.bodySize &&
        v.headingSize !== null &&
        v.headingSize <= (viewports[i - 1]?.headingSize ?? Infinity),
    )
  )
    principles.push({
      name: "Keep reading size steady",
      trigger: "Fitting a headline on a phone.",
      decision: `Reduce the heading from ${wide.headingSize}px to ${narrow.headingSize}px while keeping body text at ${wide.bodySize}px.`,
      reason:
        "More words fit on each headline line while paragraphs retain their reading size.",
      tradeoff: "The smaller size difference gives the headline less emphasis.",
      evidence: viewports.map(
        (v) =>
          `responsive.viewports · ${v.width}px · heading ${v.headingSize}px, body ${v.bodySize}px`,
      ),
    });

  if (gap > 0 && sectionPadding >= 3 * gap)
    principles.push({
      name: "Group content with space",
      trigger: "Starting a new section after a group of related items.",
      decision: `Start with --space-section-padding (${sectionPadding}px) between topics and --space-gap (${gap}px) within groups.`,
      reason:
        "The larger pause signals a change of topic before the next heading is read.",
      tradeoff: `Section padding takes up ${Number((sectionPadding / gap).toFixed(1))} times the typical gap, leaving less room for content above the fold.`,
      evidence: [
        `spacing.sectionPadding · ${sectionPadding}px`,
        `spacing.gap · ${gap}px`,
      ],
    });
  return principles.length ? { version: 1, principles } : undefined;
}
