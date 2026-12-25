import { contrast, normalizeColor } from "@stylenome/intelligence";
import type { PageCapture } from "./collect.js";
import type { SiteDna } from "./model.js";
import { median } from "./median.js";

type Audit = NonNullable<SiteDna["accessibility"]["audit"]>;
type Layout = NonNullable<SiteDna["layout"]>;
interface Page {
  path: string;
  captures: PageCapture[];
}

const maxAudited = 60;
const maxFailures = 8;

/** Counts equal items and returns the most common first. */
function count<T>(items: T[], key: (item: T) => string) {
  const found = new Map<string, { item: T; count: number }>();
  for (const item of items) {
    const entry = found.get(key(item));
    if (entry) entry.count++;
    else found.set(key(item), { item, count: 1 });
  }
  return [...found.values()].sort((a, b) => b.count - a.count);
}

/** Text that fails WCAG AA on one page, with the colors that were measured. */
export function auditContrast({ elements }: PageCapture) {
  let checked = 0;
  let unmeasured = 0;
  const failures: Audit["pages"][number]["contrast"]["failures"] = [];
  for (const element of elements) {
    // WCAG exempts inactive controls.
    if (!element.hasText || element.exempt) continue;
    const text = normalizeColor(element.color);
    const background = normalizeColor(element.backdrop);
    if (element.overImage || !text || !background) {
      unmeasured++;
      continue;
    }
    checked++;
    const large =
      element.fontSize >= 24 ||
      (element.fontSize >= 18.66 && element.fontWeight >= 700);
    const required = large ? 3 : 4.5;
    const ratio = contrast(text, background);
    if (ratio < required)
      failures.push({
        selector: element.selector ?? element.tag,
        text,
        background,
        // Rounding up could show a failing 4.499 as the 4.5 it misses.
        ratio: Math.floor(ratio * 100) / 100,
        required,
        fontSize: element.fontSize,
        fontWeight: element.fontWeight,
        count: 1,
      });
  }
  return { checked, unmeasured, failures };
}

/** Contrast, focus, names and landmarks of every page, worst pages first. */
export function auditPages(pages: Page[]): Audit {
  const audited = pages.flatMap(({ path, captures: [capture] }) => {
    if (!capture) return [];
    const { failures, ...contrast } = auditContrast(capture);
    const groups = count(failures, ({ selector, text, background, required }) =>
      [selector, text, background, required].join(),
    );
    return [
      {
        path,
        contrast: {
          ...contrast,
          failed: failures.length,
          failures: groups
            .slice(0, maxFailures)
            .map(({ item, count }) => ({ ...item, count })),
        },
        focus: capture.focus ?? null,
        images: capture.images,
        imagesMissingAlt: capture.imagesMissingAlt,
        unnamedButtons: capture.elements.filter(
          ({ labelled }) => labelled === false,
        ).length,
        landmarks: capture.landmarks,
      },
    ];
  });
  const problems = ({
    contrast,
    focus,
    imagesMissingAlt,
    unnamedButtons,
  }: (typeof audited)[number]) =>
    contrast.failed +
    (focus ? focus.stops - focus.visible : 0) +
    imagesMissingAlt +
    unnamedButtons;
  return {
    version: 1,
    checkedPages: audited.length,
    pagesWithProblems: audited.filter((page) => problems(page) > 0).length,
    pages: audited
      .sort((a, b) => problems(b) - problems(a))
      .slice(0, maxAudited),
  };
}

/** Which blocks sit on one grid, how far apart they are and which edges they share. */
export function relateLayout(pages: Page[]): Layout | null {
  const measured = pages.flatMap(({ path, captures: [capture] }) =>
    capture?.layout ? [{ path, ...capture.layout }] : [],
  );
  const pagesOf = (paths: string[]) => new Set(paths).size;
  const grids = measured.flatMap(({ path, grids }) =>
    grids.map((grid) => ({ path, ...grid })),
  );
  const pairs = measured.flatMap(({ path, pairs }) =>
    pairs.map((pair) => ({ path, ...pair })),
  );
  const edges = measured.flatMap(({ path, edges }) =>
    edges.map((edge) => ({ path, ...edge })),
  );
  if (!grids.length && !pairs.length && !edges.length) return null;

  const gridKey = ({ columns, gap, rowGap, even }: (typeof grids)[number]) =>
    [columns, gap, rowGap, even].join();
  const pairKey = ({ from, to }: (typeof pairs)[number]) => `${from} ${to}`;
  const inside = /^(heading|text|action|label)$/;
  const gapsBetween = (kind: "within" | "between") =>
    pairs
      .filter(
        ({ from, to }) =>
          (kind === "within") === (inside.test(from) && inside.test(to)),
      )
      .map(({ gap }) => gap);
  const within = median(gapsBetween("within"));
  const between = median(gapsBetween("between"));
  const total = edges.reduce((sum, edge) => sum + edge.count, 0);
  const shared = new Map<number, { count: number; paths: string[] }>();
  for (const { x, count, path } of edges) {
    const entry = shared.get(x) ?? { count: 0, paths: [] };
    entry.count += count;
    entry.paths.push(path);
    shared.set(x, entry);
  }
  return {
    version: 1,
    width: pages[0]!.captures[0]!.width,
    pages: measured.length,
    grids: count(grids, gridKey)
      .slice(0, 8)
      .map(({ item, count }) => {
        const same = grids.filter((grid) => gridKey(grid) === gridKey(item));
        return {
          columns: item.columns,
          gap: item.gap,
          rowGap: item.rowGap,
          even: item.even,
          width: median(same.map(({ width }) => width)),
          count,
          pages: pagesOf(same.map(({ path }) => path)),
        };
      }),
    pairs: count(pairs, pairKey)
      .filter(({ count }) => count > 1)
      .slice(0, 12)
      .map(({ item, count: total }) => {
        const same = pairs.filter((pair) => pairKey(pair) === pairKey(item));
        const [usual] = count(same, ({ gap }) => String(gap));
        return {
          from: item.from,
          to: item.to,
          gap: usual!.item.gap,
          count: total,
          share: Math.round((usual!.count / total) * 100) / 100,
          pages: pagesOf(same.map(({ path }) => path)),
        };
      }),
    edges: [...shared]
      .map(([x, { count, paths }]) => ({
        x,
        count,
        share: Math.round((count / total) * 100) / 100,
        pages: pagesOf(paths),
      }))
      .filter(({ count }) => count > 1)
      .sort((a, b) => b.count - a.count)
      .slice(0, 6),
    proximity: within && between ? { within, between } : null,
  };
}
