import type { LibraryItem } from "@stylenome/api-client";
import { contrast, hex } from "../ui/themes/palette";
import { indexInks } from "./inks";

const dayMs = 86_400_000;
const staleDays = 30;

/** The days shown in usage views, oldest first. Usage is stored by UTC day. */
export const usageDays = 14;
const recentDays = (now: number) =>
  Array.from({ length: usageDays }, (_, i) =>
    new Date(now - (usageDays - 1 - i) * dayMs).toISOString().slice(0, 10),
  );

export function usageByDay(items: LibraryItem[], now = Date.now()) {
  return recentDays(now).map((day) => ({
    day,
    calls: items
      .flatMap((item) => Object.values(item.usage?.days[day] ?? {}))
      .reduce((sum, calls) => sum + calls, 0),
  }));
}

export function usageByTool(items: LibraryItem[], now = Date.now()) {
  const tools = new Map<string, number>();
  for (const day of recentDays(now))
    for (const item of items)
      for (const [tool, calls] of Object.entries(item.usage?.days[day] ?? {}))
        tools.set(tool, (tools.get(tool) ?? 0) + calls);
  return [...tools].sort((a, b) => b[1] - a[1]);
}

export const callsTo = (item: LibraryItem) =>
  usageByDay([item]).reduce((sum, { calls }) => sum + calls, 0);

export function totals(items: LibraryItem[]) {
  const sum = (key: "pages" | "screenshots" | "components" | "motions") =>
    items.reduce((total, item) => total + (item.stats?.[key] ?? 0), 0);
  return {
    mashups: items.filter((item) => item.kind === "mashup").length,
    pages: sum("pages"),
    screenshots: sum("screenshots"),
    // A mashup borrows its components from scans that are already counted.
    components: items
      .filter((item) => item.kind === "scan")
      .reduce((total, item) => total + (item.stats?.components ?? 0), 0),
    motions: sum("motions"),
    colors: indexInks(items, Infinity).length,
  };
}

export function fonts(items: LibraryItem[]) {
  const found = new Map<string, number>();
  for (const { font } of items)
    if (font) found.set(font, (found.get(font) ?? 0) + 1);
  return [...found].sort((a, b) => b[1] - a[1]);
}

export interface Moment {
  kind: "scanned" | "rescanned" | "mixed" | "shared" | "used" | "failed";
  id: string;
  name: string;
  text: string;
  at: string;
}

/** What happened to the designs, newest first, from the times they store. */
export function activity(items: LibraryItem[], limit = 5): Moment[] {
  return items
    .flatMap((item): Moment[] => {
      const moment = (
        kind: Moment["kind"],
        text: string,
        at: string | null | undefined,
      ) => (at ? [{ kind, id: item.id, name: item.name, text, at }] : []);
      const { createdAt, rescannedAt, share, usage } = item;
      return [
        ...(item.kind === "mashup"
          ? moment("mixed", "was mixed", createdAt)
          : item.status === "failed"
            ? moment("failed", "could not be scanned", createdAt)
            : moment("scanned", "was scanned", createdAt)),
        ...moment("rescanned", "was scanned again", rescannedAt),
        ...moment("shared", "got a share link", share?.createdAt),
        ...moment("used", "was read by a coding tool", usage?.lastAt),
      ];
    })
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, limit);
}

export interface Step {
  title: string;
  detail: string;
  href: string;
}

/** At most one suggestion of each kind, the most useful first. */
export function nextSteps(items: LibraryItem[], now = Date.now()): Step[] {
  const scans = items.filter((item) => item.kind === "scan");
  const ready = scans.filter((item) => item.link);
  const report = (item: LibraryItem) => "/dashboard/" + item.id;
  const age = (item: LibraryItem) =>
    Math.floor((now - Date.parse(item.rescannedAt ?? item.createdAt)) / dayMs);
  const failed = scans.find((item) => item.status === "failed");
  const faint = ready
    .filter((item) => item.stats?.contrastFailures)
    .sort((a, b) => b.stats!.contrastFailures - a.stats!.contrastFailures)[0];
  const stale = ready
    .filter((item) => age(item) >= staleDays)
    .sort((a, b) => age(b) - age(a))[0];
  const unsaved = ready.find((item) => !item.saved);
  const steps: (Step | false | undefined)[] = [
    failed && {
      title: `Retry ${failed.name}`,
      detail: failed.failure ?? "The scan failed",
      href: report(failed),
    },
    ready.length > 0 &&
      !items.some((item) => item.share) && {
        title: "Connect a coding tool",
        detail: "Let it read your tokens over MCP",
        href: "/dashboard?tab=agents",
      },
    ready.length > 1 &&
      !items.some((item) => item.kind === "mashup") && {
        title: `Mix ${ready[0]!.name} with ${ready[1]!.name}`,
        detail: "Start a mashup from your two latest scans",
        href: `/dashboard?tab=mashup&source=${ready[0]!.id}&source=${ready[1]!.id}`,
      },
    faint && {
      title: `Check contrast in ${faint.name}`,
      detail: `${faint.stats!.contrastFailures} of ${faint.stats!.contrastChecked} text pairs fall below AA`,
      href: report(faint) + "#colors",
    },
    stale && {
      title: `Rescan ${stale.name}`,
      detail: `Last read ${age(stale)} days ago`,
      href: report(stale),
    },
    unsaved && {
      title: `Keep ${unsaved.name}`,
      detail: "It is not in your library yet",
      href: report(unsaved),
    },
  ];
  return steps.filter((step) => !!step).slice(0, 4);
}

/** Color pairs that pass AA as text, the most colorful first. */
export function readablePairs(palette: string[], limit = 6) {
  const colors = [...new Set(palette)].filter((color) => hex.test(color));
  const range = (color: string) => {
    const values = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
    return Math.max(...values) - Math.min(...values);
  };
  return colors
    .flatMap((back, i) =>
      colors.slice(i + 1).map((text) => ({
        back,
        text,
        ratio: contrast(back, text),
        color: range(back) + range(text),
      })),
    )
    .filter(({ ratio }) => ratio >= 4.5)
    .sort((a, b) => b.color - a.color || b.ratio - a.ratio)
    .slice(0, limit);
}
