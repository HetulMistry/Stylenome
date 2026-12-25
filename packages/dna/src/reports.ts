import type { SiteDna, TypeStep } from "./model.js";

export const list = (items: string[]) =>
  items.map((item) => `- ${item}`).join("\n");
export const table = (head: string[], rows: (string | number)[][]) =>
  [
    `| ${head.join(" | ")} |`,
    `| ${head.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${row.join(" | ")} |`),
  ].join("\n");

export const oneLine = (value: string) =>
  value.replace(/[\x00-\x1f<>\x60|\u2028\u2029]/g, " ");

/** Where the values in a file came from. */
export const origin = (dna: SiteDna) =>
  dna.provenance
    ? `A mashup of ${[...new Set(Object.values(dna.provenance))].map(oneLine).join(", ")}.`
    : `Measured from ${dna.sourceUrl} on ${dna.capturedAt.slice(0, 10)}: ${dna.coverage.scanned} pages read of ${dna.coverage.discovered} found.`;

/** What was wrong on which page, with the values that were measured. */
export function auditReport({ accessibility: { audit } }: SiteDna) {
  if (!audit) return "";
  const text = (value: string) => `\`${oneLine(value)}\``;
  const failures = audit.pages.flatMap(({ path, contrast }) =>
    contrast.failures.map((failure) => ({ path, ...failure })),
  );
  const focused = audit.pages.flatMap(({ path, focus }) =>
    focus ? [{ path, ...focus }] : [],
  );
  return [
    `### Audit by page\n\nAutomated checks at desktop width found something to fix on ${audit.pagesWithProblems} of ${audit.checkedPages} pages. They do not replace a review with a keyboard and a screen reader.`,
    audit.pages.length
      ? table(
          [
            "Page",
            "Text below AA",
            "Text over pictures",
            "Focus shown",
            "Images without alt",
            "Unnamed buttons",
          ],
          audit.pages
            .slice(0, 12)
            .map(({ path, contrast, focus, ...page }) => [
              text(path),
              `${contrast.failed} of ${contrast.checked}`,
              contrast.unmeasured,
              focus ? `${focus.visible} of ${focus.stops}` : "not tested",
              `${page.imagesMissingAlt} of ${page.images}`,
              page.unnamedButtons,
            ]),
        )
      : "",
    failures.length
      ? `Contrast evidence:\n\n${table(
          ["Page", "Element", "Text", "Background", "Ratio", "Needed", "Seen"],
          failures
            .slice(0, 16)
            .map((failure) => [
              text(failure.path),
              text(failure.selector),
              failure.text,
              failure.background,
              failure.ratio,
              failure.required,
              failure.count,
            ]),
        )}`
      : "",
    focused.length
      ? `Focus evidence, from pressing Tab:\n\n${list(
          focused.flatMap(({ path, samples, missing }) => [
            ...samples
              .slice(0, 3)
              .map(
                ({ selector, indicator }) =>
                  `${text(path)} ${text(selector)} shows ${text(indicator)}`,
              ),
            ...(missing.length
              ? [
                  `${text(path)} no visible change on ${missing.slice(0, 5).map(text).join(", ")}`,
                ]
              : []),
          ]),
        )}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** How blocks sit relative to each other, as opposed to single values. */
export function layoutReport({ layout }: SiteDna) {
  if (!layout) return "";
  const { grids, pairs, edges, proximity } = layout;
  return [
    `### Layout relationships\n\nMeasured on ${layout.pages} pages in a ${layout.width}px window.`,
    grids.length
      ? table(
          [
            "Columns",
            "Widths",
            "Gap",
            "Row gap",
            "Grid width",
            "Seen",
            "Pages",
          ],
          grids.map((grid) => [
            grid.columns,
            grid.even ? "equal" : "mixed",
            `${grid.gap}px`,
            `${grid.rowGap}px`,
            `${grid.width}px`,
            grid.count,
            grid.pages,
          ]),
        )
      : "",
    pairs.length
      ? table(
          ["Above", "Below", "Space between", "Consistency", "Seen", "Pages"],
          pairs.map((pair) => [
            pair.from,
            pair.to,
            `${pair.gap}px`,
            `${Math.round(pair.share * 100)}%`,
            pair.count,
            pair.pages,
          ]),
        )
      : "",
    list(
      [
        proximity
          ? `Text that belongs together sits ${proximity.within}px apart, separate groups ${proximity.between}px. Keep that ratio of 1 to ${Math.round((proximity.between / proximity.within) * 10) / 10}.`
          : "",
        edges.length
          ? `Shared left edges: ${edges.map(({ x, share }) => `${x}px (${Math.round(share * 100)}% of blocks)`).join(", ")}.`
          : "",
      ].filter(Boolean),
    ),
  ]
    .filter(Boolean)
    .join("\n\n");
}

export const scaleTable = (steps: TypeStep[]) =>
  table(
    ["Role", "Size", "Line height", "Weight", "Tracking", "Case"],
    steps.map((s) => [
      s.role,
      `${s.size}px`,
      s.lineHeight ?? "normal",
      s.weight,
      s.letterSpacing,
      s.transform === "none" ? "as written" : s.transform,
    ]),
  );
