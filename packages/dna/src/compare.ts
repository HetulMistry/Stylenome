import type { DnaColor, SiteDna, TypeStep } from "./model.js";

export interface TokenEvidence {
  /** Elements the value was counted on. Null when the scan kept no count. */
  uses: number | null;
  /** Components and CSS variables of that scan that carry the value. */
  seen: string[];
}
export interface TokenChange {
  group: string;
  token: string;
  kind: "changed" | "added" | "removed";
  before: string | null;
  after: string | null;
  /** False for differences that are too small or too loosely tied to a role. */
  drift: boolean;
  difference: string | null;
  evidence: { before: TokenEvidence | null; after: TokenEvidence | null };
}
interface Token {
  group: string;
  name: string;
  value: string;
  uses: number | null;
  /** Another way the scan writes this value, such as a role variable. */
  alias?: string;
  /** Not tied to a role, so it is listed but never flagged. */
  loose?: boolean;
}

const maxSeen = 4;

function oklab(hex: string) {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
/** Perceptual distance on a scale where black to white is 100. */
export function colorDistance(a: string, b: string) {
  const other = oklab(b);
  return 100 * Math.hypot(...oklab(a).map((value, i) => value - other[i]!));
}

/** The smallest difference that counts as drift, by group. */
const tolerance: Record<string, number> = {
  "Line height": 0.05,
  "Font weight": 50,
  "Letter spacing": 0.2,
  "Mobile line height": 0.05,
  "Mobile font weight": 50,
  "Mobile letter spacing": 0.2,
};

function measure(group: string, before: string, after: string) {
  const hex = /^#[\da-f]{6}$/;
  if (hex.test(before) && hex.test(after)) {
    const distance = colorDistance(before, after);
    return {
      drift: distance >= 2,
      difference: `Color distance ${distance.toFixed(1)}`,
    };
  }
  const number = /^(-?[\d.]+)(px|ms)?$/;
  const [from, to] = [before.match(number), after.match(number)];
  if (!from || !to || from[2] !== to[2])
    return { drift: true, difference: null };
  // A pill is written as a huge radius, so its distance says nothing.
  if (group === "Radius" && (from[1] === "999" || to[1] === "999"))
    return { drift: true, difference: "Pill shape" };
  const delta = Number(to[1]) - Number(from[1]);
  const amount = `${delta > 0 ? "+" : ""}${Number(delta.toFixed(2))}${to[2] ?? ""}`;
  const percent = Number(from[1])
    ? ` (${delta > 0 ? "+" : ""}${Math.round((delta / Math.abs(Number(from[1]))) * 100)}%)`
    : "";
  return {
    // The margin keeps 1.55 - 1.5 from falling just below its own limit.
    drift: Math.abs(delta) + 1e-9 >= (tolerance[group] ?? 1),
    difference: amount + percent,
  };
}

function tokensOf(dna: SiteDna) {
  const tokens: Token[] = [];
  const add = (
    group: string,
    name: string,
    value: string | number | null,
    extra: Partial<Token> = {},
  ) => {
    if (value !== null)
      tokens.push({ group, name, value: String(value), uses: null, ...extra });
  };
  const loose = (group: string, values: (string | number)[], unit = "") => {
    for (const value of new Set(values))
      add(group, `${value}${unit}`, `${value}${unit}`, { loose: true });
  };
  const palette = (group: string, colors: DnaColor[]) => {
    for (const { hex, role, uses } of colors)
      if (role === "other") add(group, hex, hex, { uses, loose: true });
      else add(group, role, hex, { uses, alias: `var(--color-${role})` });
  };
  const typeScale = (scale: TypeStep[], mobile: boolean) => {
    const group = (name: string) =>
      mobile ? `Mobile ${name.toLowerCase()}` : name;
    for (const step of scale) {
      add(group("Type size"), step.role, `${step.size}px`);
      add(group("Font weight"), step.role, step.weight);
      add(group("Line height"), step.role, step.lineHeight);
      add(
        group("Letter spacing"),
        step.role,
        step.letterSpacing === "normal" ? "0px" : step.letterSpacing,
      );
      add(group("Text transform"), step.role, step.transform);
    }
  };

  const { color, typography, spacing, shape, motion, responsive } = dna;
  palette("Color", color.colors);
  if (color.dark) palette("Dark color", color.dark);
  for (const { role, name } of typography.families) add("Font", role, name);
  typeScale(typography.scale, false);
  typeScale(typography.mobileScale, true);
  add("Spacing", "base", `${spacing.base}px`);
  add("Spacing", "gap", `${spacing.gap}px`);
  add("Spacing", "section padding", `${spacing.sectionPadding}px`);
  if (spacing.containerWidth !== null)
    add("Spacing", "container", `${spacing.containerWidth}px`);
  loose("Spacing", spacing.scale, "px");
  add("Radius", "control", `${shape.controlRadius}px`, {
    ...(shape.pill ? { alias: "9999px" } : {}),
  });
  add("Radius", "card", `${shape.cardRadius}px`);
  loose("Radius", shape.radii, "px");
  add("Depth", "style", shape.depth);
  loose("Shadow", shape.shadows);
  loose("Duration", motion.durations, "ms");
  loose("Easing", motion.easings);
  loose("Breakpoint", responsive.breakpoints, "px");
  return new Map(
    tokens.map((token) => [`${token.group}/${token.name}`, token]),
  );
}

function evidence(dna: SiteDna, token: Token): TokenEvidence {
  // Matches whole values only: 6px must not be found inside 16px.
  const carries = (text: string) =>
    [token.value, token.alias].some(
      (value) =>
        value &&
        new RegExp(
          `(^|[\\s,(])${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[\\s,)])`,
          "i",
        ).test(text),
    );
  const properties: Record<string, RegExp> = {
    Color: /color|background|border$/,
    "Type size": /^font-size$/,
    "Font weight": /^font-weight$/,
    Spacing: /^padding$/,
    Radius: /^border-radius$/,
    Shadow: /^box-shadow$/,
  };
  const property = properties[token.group];
  const components = property
    ? dna.components.components.flatMap(({ kind, variants }) =>
        variants.flatMap(({ style, count }) =>
          Object.entries(style)
            .filter(([name, value]) => property.test(name) && carries(value))
            .map(([name]) => ({ place: `${kind} ${name}`, count })),
        ),
      )
    : [];
  const places = new Map<string, number>();
  for (const { place, count } of components)
    places.set(place, (places.get(place) ?? 0) + count);
  const variables = /Color|Spacing|Radius|Type size/.test(token.group)
    ? Object.entries(dna.variables)
        .filter(([, value]) => value.trim().toLowerCase() === token.value)
        .map(([name]) => (name.startsWith("--") ? name : `--${name}`))
    : [];
  return {
    uses: token.uses,
    seen: [
      ...[...places]
        .sort((a, b) => b[1] - a[1])
        .map(([place, count]) => `${place} (${count})`),
      ...variables,
    ].slice(0, maxSeen),
  };
}

export interface VisualChange {
  path: string;
  width: number;
  /** The share of the picture that looks different, from 0 to 1. */
  changed: number;
  /** Where, as shares of the width and height of the later picture. */
  regions: { left: number; top: number; width: number; height: number }[];
}

// JPEG noise and font smoothing stay below this, out of 255.
const blockTolerance = 8;
const maxRegions = 12;

/**
 * Compares the screenshots both scans took of the same page and width.
 * shortcut: blocks are compared in place, so content that moved down counts as
 * changed. Align the rows first if long pages report too much.
 */
export function compareScreens(before: SiteDna, after: SiteDna) {
  return after.screenshots.flatMap((shot): VisualChange[] => {
    const earlier = before.screenshots.find(
      ({ path, width }) => path === shot.path && width === shot.width,
    );
    const { blocks } = shot;
    const old = earlier?.blocks;
    if (!blocks || !old || blocks.columns !== old.columns) return [];
    const { columns } = blocks;
    const count = (colors: string) => colors.length / 6;
    const rows = Math.ceil(count(blocks.colors) / columns);
    const total = Math.max(count(blocks.colors), count(old.colors));
    const differs = (at: number) => {
      const [a, b] = [old, blocks].map(({ colors }) =>
        colors.slice(at * 6, at * 6 + 6),
      ) as [string, string];
      return (
        a.length !== b.length ||
        [0, 2, 4].some(
          (i) =>
            Math.abs(
              parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16),
            ) > blockTolerance,
        )
      );
    };
    let changed = 0;
    const bands: {
      top: number;
      bottom: number;
      left: number;
      right: number;
    }[] = [];
    for (let at = 0; at < total; at++) {
      if (!differs(at)) continue;
      changed++;
      const row = Math.floor(at / columns);
      const column = at % columns;
      // The later picture can be shorter. What it lost has no place in it.
      if (row >= rows) continue;
      const band = bands.at(-1);
      if (band && row - band.bottom <= 1) {
        band.bottom = row;
        band.left = Math.min(band.left, column);
        band.right = Math.max(band.right, column);
      } else bands.push({ top: row, bottom: row, left: column, right: column });
    }
    return [
      {
        path: shot.path,
        width: shot.width,
        changed: total ? changed / total : 0,
        regions: bands.slice(0, maxRegions).map((band) => ({
          left: band.left / columns,
          top: band.top / rows,
          width: (band.right - band.left + 1) / columns,
          height: (band.bottom - band.top + 1) / rows,
        })),
      },
    ];
  });
}

/**
 * Lists every token that differs between two scans, with what each scan saw.
 * The same two designs always give the same result.
 */
export function compareDna(before: SiteDna, after: SiteDna) {
  const old = tokensOf(before);
  const current = tokensOf(after);
  const changes: TokenChange[] = [];
  const notes: string[] = [];
  let unchanged = 0;

  // A theme found by only one scan is one change, not one for every color.
  if (!before.color.dark !== !after.color.dark) {
    const count = (dna: SiteDna) =>
      dna.color.dark ? `${dna.color.dark.length} colors` : null;
    changes.push({
      group: "Dark color",
      token: "palette",
      kind: after.color.dark ? "added" : "removed",
      before: count(before),
      after: count(after),
      drift: true,
      difference: null,
      evidence: { before: null, after: null },
    });
    for (const tokens of [old, current])
      for (const [key, { group }] of tokens)
        if (group === "Dark color") tokens.delete(key);
  }

  for (const key of new Set([...old.keys(), ...current.keys()])) {
    const from = old.get(key);
    const to = current.get(key);
    if (from && to && from.value === to.value) {
      unchanged++;
      continue;
    }
    const { group, name, loose } = (to ?? from)!;
    changes.push({
      group,
      token: name,
      kind: !from ? "added" : !to ? "removed" : "changed",
      before: from?.value ?? null,
      after: to?.value ?? null,
      ...(from && to
        ? measure(group, from.value, to.value)
        : { drift: !loose, difference: null }),
      evidence: {
        before: from ? evidence(before, from) : null,
        after: to ? evidence(after, to) : null,
      },
    });
  }

  const host = (dna: SiteDna) =>
    new URL(dna.sourceUrl).hostname.replace(/^www\./, "");
  if (host(before) !== host(after))
    notes.push(
      `These scans read different websites: ${host(before)} and ${host(after)}.`,
    );
  if (before.coverage.scanned !== after.coverage.scanned)
    notes.push(
      `The earlier scan read ${before.coverage.scanned} pages and the later one ${after.coverage.scanned}, so some differences can come from the pages alone.`,
    );
  if (Boolean(before.construction) !== Boolean(after.construction))
    notes.push("Only one of these scans was organized with an AI model.");
  const visual = compareScreens(before, after);
  if (after.screenshots.length && !visual.length)
    notes.push(
      "The screenshots were not compared, because these scans have no measured screenshots of the same pages.",
    );
  return { changes, unchanged, visual, notes };
}
