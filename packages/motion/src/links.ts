import { cleanText, cleanStyle, appearance } from "./build.js";
import type { RawLinks } from "./collect.js";
import { follows } from "./follow.js";
import type { Link, Style } from "./model.js";
import { simplify } from "./timeline.js";

const maxLinks = 60;
const numbers = (value: string) =>
  (value.match(/-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gi) ?? []).map(Number);
const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
/** Any computed transform as the sixteen numbers of matrix3d(). */
export const matrixOf = (value = "none") => {
  const list = numbers(value.replace("matrix3d", "matrix"));
  if (list.length === 16) return list;
  const [a, b, c, d, x, y] = list;
  return list.length === 6
    ? [a!, b!, 0, 0, c!, d!, 0, 0, 0, 0, 1, 0, x!, y!, 0, 1]
    : identity;
};
const valueOf = (name: string, value: string) =>
  name === "transform" ? matrixOf(value) : numbers(value);

/**
 * Finds what follows scrolling or the pointer. The page was visited at the same
 * positions twice, so anything that only plays with time is told apart.
 */
export function buildLinks(page: string, raw: RawLinks): Link[] {
  const links: Link[] = [];
  for (const { element, samples, inline, section } of raw.elements) {
    for (const input of ["scroll", "pointer"] as const) {
      const own = samples.filter((sample) => sample.kind === input);
      const names = Object.keys(own[0]?.style ?? {}).filter((name) =>
        follows(
          own.map(({ at, style }) => ({
            at: at.join(),
            value: valueOf(name, style[name]!),
          })),
          samples
            .filter((sample) => sample.kind === "idle")
            .map(({ style }) => valueOf(name, style[name]!)),
        ),
      );
      const seen = new Set<string>();
      const stops = own.filter(
        ({ at }) => !seen.has(at.join()) && seen.add(at.join()),
      );
      const pinned =
        section && input === "scroll" ? pinnedRange(stops, raw.height) : null;
      if (!names.length && !pinned) continue;
      const pick = (style: Style) =>
        cleanStyle(
          Object.fromEntries(names.map((name) => [name, style[name]!])),
        ) as Style;
      const shared = {
        page: cleanText(page, 200),
        selector: cleanText(element.selector, 200),
        element: appearance(element),
        x: element.x ?? 0,
        /** Written by a script, rather than by a CSS scroll timeline. */
        scripted: inline,
      };
      if (input === "pointer") {
        const at = (x: number, y: number) =>
          stops.find((stop) => stop.at[0] === x && stop.at[1] === y);
        const rest = at(0, 0);
        const sides = [at(-0.8, 0), at(0.8, 0), at(0, -0.8), at(0, 0.8)];
        if (!rest || sides.some((side) => !side)) continue;
        const [left, right, top, bottom] = sides as (typeof rest)[];
        const middle = matrixOf(rest.style.transform);
        const slope = (from: typeof rest, to: typeof rest) => {
          const end = matrixOf(to.style.transform);
          return matrixOf(from.style.transform).map(
            (value, i) => Math.round(((end[i]! - value) / 1.6) * 1e5) / 1e5,
          );
        };
        const response = {
          rest: middle.map((value) => Math.round(value * 1e5) / 1e5),
          x: slope(left!, right!),
          y: slope(top!, bottom!),
        };
        links.push({
          ...shared,
          id: "",
          input,
          range: null,
          pinned: null,
          keyframes: [],
          response: names.includes("transform") ? response : null,
          // Travelling as far as the pointer does means following it.
          cursor: response.x[12]! > raw.width * 0.4,
          properties: names,
        });
        continue;
      }
      const same = (a: Style, b: Style) =>
        JSON.stringify(a) === JSON.stringify(b);
      const styles = stops.map(({ style }) => pick(style));
      let from = 0;
      let to = styles.length - 1;
      while (from < to && same(styles[from]!, styles[from + 1]!)) from++;
      while (to > from && same(styles[to]!, styles[to - 1]!)) to--;
      const start = stops[from]!.at[0];
      const length = stops[to]!.at[0] - start;
      links.push({
        ...shared,
        id: "",
        input,
        range: names.length
          ? [Math.round(start), Math.round(start + length)]
          : null,
        pinned,
        keyframes: names.length
          ? simplify(
              stops.slice(from, to + 1).map(({ at }, i) => ({
                offset: Math.round(((at[0] - start) / length) * 1000) / 1000,
                style: styles[from + i]!,
              })),
            )
          : [],
        response: null,
        cursor: false,
        properties: names,
      });
    }
  }
  const area = ({ element }: Link) => element.width * element.height;
  return links
    .sort((a, b) => area(b) - area(a))
    .slice(0, maxLinks)
    .map((link, i) => ({ ...link, id: `sn-l${i + 1}` }));
}

/** Where an element stays put in the window while the page scrolls under it. */
function pinnedRange(
  stops: RawLinks["elements"][number]["samples"],
  viewport: number,
): [number, number] | null {
  let best: [number, number] | null = null;
  let start: number | null = null;
  let moved = false;
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1]!;
    const b = stops[i]!;
    const still =
      Math.abs(b.top - a.top) < 2 && a.top < viewport && a.top + a.tall > 0;
    if (!still) {
      moved ||= Math.abs(b.top - a.top) > 2;
      start = null;
      continue;
    }
    start ??= a.at[0];
    if (!best || b.at[0] - start > best[1] - best[0])
      best = [Math.round(start), Math.round(b.at[0])];
  }
  // Fixed all the way is a fixed header, not a pinned section.
  return moved && best && best[1] - best[0] >= viewport * 0.4 ? best : null;
}

const declarations = (style: Style) =>
  Object.entries(style)
    .map(([name, value]) => `${name}: ${value};`)
    .join(" ");

/** CSS that needs no script for scrolling, and two variables for the pointer. */
export function linkRules(link: Link, preview = false) {
  const { id, keyframes, range, response, pinned } = link;
  const note = `/* ${link.input === "scroll" ? "follows scrolling" : link.cursor ? "follows the cursor" : "follows the pointer"}: ${link.selector.replace(/\*/g, "")} */`;
  const rules = [note];
  if (pinned && !preview)
    rules.push(
      `/* Stays in place from ${pinned[0]}px to ${pinned[1]}px. Give its parent ${pinned[1] - pinned[0]}px of extra height. */`,
      `.${id}-pin { position: sticky; top: 0; }`,
    );
  if (keyframes.length && range)
    rules.push(
      `@keyframes ${id} {\n${keyframes.map(({ offset, style }) => `  ${Math.round(offset * 1000) / 10}% { ${declarations(style)} }`).join("\n")}\n}`,
      preview
        ? `.${id} { animation: ${id} 1000ms linear both paused; }`
        : `.${id} { animation: ${id} linear both; animation-timeline: scroll(root); animation-range: ${range[0]}px ${range[1]}px; }`,
    );
  if (response) {
    const cells = response.rest.map((value, i) => {
      const x = response.x[i]!;
      const y = response.y[i]!;
      return x || y
        ? `calc(${value} + ${x} * var(--sn-x, 0) + ${y} * var(--sn-y, 0))`
        : String(value);
    });
    rules.push(`.${id} { transform: matrix3d(${cells.join(", ")}); }`);
  }
  return rules.join("\n");
}
