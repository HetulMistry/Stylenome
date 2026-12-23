import {
  chroma,
  composite,
  contrast,
  normalizeColor,
  parseColor,
  tidyColors,
} from "@stylenome/intelligence";
export { chroma, contrast } from "@stylenome/intelligence";
import { median } from "./median.js";
import { inferDecisions } from "./decisions.js";
import type { CapturedElement, PageCapture } from "./collect.js";
import { cssText, resolveVariables, splitCss } from "./css.js";
import type { CssFacts } from "./css.js";
import { siteDnaSchema } from "./model.js";
import type { ColorRole, DnaColor, SiteDna, TypeStep } from "./model.js";

export interface PageSample {
  path: string;
  /** One capture per viewport, widest first. */
  captures: PageCapture[];
}
export interface AnalyzeInput {
  sourceUrl: string;
  pages: PageSample[];
  css: CssFacts;
  dark: PageCapture | null;
  themes?: SiteDna["themes"];
  coverage: SiteDna["coverage"];
  screenshots: SiteDna["screenshots"];
}

/** Counts values, by weight when given, and returns the heaviest first. */
function tally<T>(
  items: Iterable<T>,
  key: (item: T) => string = String,
  weight: (item: T) => number = () => 1,
) {
  const map = new Map<string, { item: T; count: number; weight: number }>();
  for (const item of items) {
    const id = key(item);
    const entry = map.get(id) ?? { item, count: 0, weight: 0 };
    entry.count++;
    entry.weight += weight(item);
    map.set(id, entry);
  }
  return [...map.values()].sort((a, b) => b.weight - a.weight);
}
const top = <T>(items: Iterable<T>, max: number) =>
  tally(items)
    .slice(0, max)
    .map(({ item }) => item);

/** Strips anything that could break out of the Markdown the DNA file is made of. */
export const sanitize = (value: string, max = 90) =>
  value
    .replace(/[\u0000-\u001f\u200b-\u200f\u2028-\u202e`<>*_#|[\]{}\\"]/g, " ")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

const isColorful = (hex: string) => chroma(hex) > 0.25;
const characters = (e: CapturedElement) => Math.max(1, e.textLength ?? 1);
/** Navigation and footers repeat small text that says little about content. */
const content = (elements: CapturedElement[]) => {
  const found = elements.filter((e) => !e.chrome);
  return found.some((e) => e.hasText) ? found : elements;
};

const ringLayer =
  /^(?:inset\s+)?(#[\da-f]{6}|rgba\([^)]*\))\s+0px\s+0px\s+0px\s+([1-4])px(?:\s+inset)?$/;
/** Many sites draw outlines as a shadow without offset or blur. */
const rings = (shadow: string) =>
  splitCss(shadow).flatMap((layer) => ringLayer.exec(layer)?.[1] ?? []);

/** Gives the measured colors the jobs they do on the page. */
export function colorRolesFrom(elements: CapturedElement[]): DnaColor[] {
  const areas = new Map<string, number>();
  const texts = new Map<string, number>();
  const borders = new Map<string, number>();
  const actions = new Map<string, number>();
  const labels = new Map<string, number>();
  const links = new Map<string, number>();
  const uses = new Map<string, number>();
  const add = (map: Map<string, number>, value: string, weight: number) => {
    const hex = value ? normalizeColor(value) : null;
    if (!hex) return null;
    map.set(hex, (map.get(hex) ?? 0) + weight);
    uses.set(hex, (uses.get(hex) ?? 0) + 1);
    return hex;
  };
  let page: { hex: string; area: number } | null = null;
  for (const element of elements) {
    const area = element.width * element.height;
    const { hasText, kind, tag } = element;
    // A page without a background of its own shows the browser's white.
    const fill = add(
      areas,
      element.background || (tag === "body" ? "#ffffff" : ""),
      area,
    );
    if (fill && tag === "body") page = { hex: fill, area };
    else if (
      fill &&
      page &&
      fill !== page.hex &&
      element.position !== "fixed" &&
      area >= page.area * 0.9
    ) {
      // A wrapper that covers the whole page is what people see as the page.
      areas.set(page.hex, areas.get(page.hex)! - page.area);
      page = { hex: fill, area };
    }
    // Links and buttons have their own colors, which are not the body text's.
    if (hasText && tag !== "a" && kind !== "button")
      add(texts, element.color, characters(element));
    if (element.borderColor) add(borders, element.borderColor, 1);
    if (kind === "button" && element.background && element.labelled !== false) {
      add(actions, element.background, 1);
      add(labels, element.color, 1);
    }
    if (tag === "a" && hasText && !element.background)
      add(links, element.color, 1);
  }
  const ranked = (map: Map<string, number>) =>
    [...map].sort((a, b) => b[1] - a[1]).map(([hex]) => hex);
  const background = ranked(areas)[0] ?? "#ffffff";
  for (const element of elements)
    for (const ring of rings(element.shadow ?? "")) {
      const color = parseColor(ring);
      if (color?.alpha)
        add(borders, composite(color, element.background || background), 1);
    }

  const roles: { hex: string; role: ColorRole }[] = [];
  const taken = (hex: string) => roles.some((entry) => entry.hex === hex);
  const assign = (hex: string | undefined, role: ColorRole) => {
    if (hex) roles.push({ hex, role });
  };
  assign(background, "background");
  // A filled button says more about the accent than any number of links. Many
  // sites use black or white for it, which counts when it clearly stands out.
  const strength = (hex: string) =>
    isColorful(hex) ? 2 : contrast(hex, background) >= 4.5 ? 1 : 0;
  const accent =
    [...actions]
      .filter(([hex]) => hex !== background && strength(hex))
      .sort((a, b) => b[1] * strength(b[0]) - a[1] * strength(a[0]))[0]?.[0] ??
    ranked(links).find(isColorful) ??
    ranked(texts).find(isColorful) ??
    ranked(areas).find((hex) => hex !== background && isColorful(hex)) ??
    ranked(actions).find((hex) => hex !== background);

  const total = [...texts.values()].reduce((sum, count) => sum + count, 0);
  const readable = ranked(texts).filter(
    (hex) => contrast(hex, background) >= 4.5,
  );
  const byContrast = (a: string, b: string) =>
    contrast(b, background) - contrast(a, background);
  const common = readable.filter((hex) => texts.get(hex)! >= total * 0.1);
  const text =
    common.filter((hex) => !isColorful(hex)).sort(byContrast)[0] ??
    common[0] ??
    readable[0];
  assign(text, "text");
  assign(accent, "accent");
  if (accent) {
    const on = (matches: (e: CapturedElement) => string) =>
      elements
        .filter((e) => normalizeColor(matches(e)) === accent)
        .flatMap((e) => normalizeColor(e.color) ?? []);
    const onButtons = on((e) =>
      e.kind === "button" && e.labelled !== false ? e.background : "",
    );
    assign(
      top(
        onButtons.length ? onButtons : on((e) => (e.hasText ? e.backdrop : "")),
        1,
      )[0],
      "accent-text",
    );
  }
  const surfaces = ranked(areas).filter(
    (hex) => !taken(hex) && hex !== background,
  );
  assign(
    surfaces.find((hex) => !isColorful(hex) && contrast(hex, background) < 3) ??
      surfaces.find((hex) => !isColorful(hex)),
    "surface",
  );
  assign(
    ranked(texts).find(
      (hex) =>
        !isColorful(hex) &&
        hex !== text &&
        contrast(hex, background) >= 2 &&
        (!text || contrast(hex, background) < contrast(text, background)),
    ),
    "muted",
  );
  const lines = ranked(borders).filter((hex) => hex !== background);
  assign(lines.find((hex) => !isColorful(hex)) ?? lines[0], "border");
  assign(
    [...ranked(actions), ...ranked(uses)].find(
      (hex) => isColorful(hex) && !taken(hex),
    ),
    "accent-alt",
  );
  return [
    ...roles,
    ...ranked(uses)
      .filter((hex) => !taken(hex))
      .slice(0, 8)
      .map((hex) => ({ hex, role: "other" as const })),
  ].map((entry) => ({ ...entry, uses: uses.get(entry.hex) ?? 0 }));
}

/** Drops cut-off layers and the invisible ones utility frameworks stack up. */
export const visibleShadow = (value: string, max = 600) => {
  let length = 0;
  return splitCss(value)
    .map(tidyColors)
    .filter((layer) => {
      const color = /(?:#[\da-f]{3,8}\b|[a-z]+\([^()]*\))/i.exec(layer)?.[0];
      const sizes = layer.replace(color ?? "", "");
      return (
        !/[()]/.test(sizes) &&
        /[1-9]/.test(sizes) &&
        (!color || parseColor(color)?.alpha !== 0) &&
        (length += layer.length + 2) <= max
      );
    })
    .join(", ");
};

const generic = /^(serif|sans-serif|monospace|cursive|fantasy)$/i;
const system = /^(-apple-system|BlinkMacSystemFont|system-ui|ui-[\w-]+)$/i;
function stackNames(stack: string) {
  const names = splitCss(stack).flatMap((part) => {
    const name = part
      .replace(/["'`;<>{}|\\*]/g, "")
      // next/font writes Inter as __Inter_a1b2c3.
      .replace(/^__(.+)_[\da-f]{6}$/i, "$1")
      .replace(/_/g, " ")
      .trim()
      .slice(0, 60);
    return !name || /\bfallback\b|emoji$|\bsymbol$/i.test(name) ? [] : [name];
  });
  return [...new Set(names)];
}
function stackValue(names: string[], role: string) {
  const last =
    names.find((name) => generic.test(name)) ??
    (role === "mono" ? "monospace" : "sans-serif");
  return [...names.filter((name) => !generic.test(name)).slice(0, 4), last]
    .map((name) =>
      generic.test(name) || system.test(name) ? name : `'${name}'`,
    )
    .join(", ");
}

/** The home page sets the display size. Inner pages repeat smaller headings. */
function typeScale(
  elements: CapturedElement[],
  home: CapturedElement[],
): TypeStep[] {
  const texts = content(elements).filter((e) => e.hasText);
  const prose = texts.filter(
    (e) =>
      !/^(h[1-6]|a|button|code|pre|kbd|samp)$/.test(e.tag) &&
      e.kind !== "button" &&
      e.kind !== "badge",
  );
  const bodySize = tally(
    prose.length ? prose : texts,
    (e) => String(e.fontSize),
    characters,
  )[0]?.item.fontSize;
  const step = (
    role: string,
    matches: CapturedElement[],
    weight: (e: CapturedElement) => number = characters,
  ) => {
    const best = tally(
      matches,
      (e) => `${e.fontSize}|${e.fontWeight}|${e.textTransform}`,
      weight,
    )[0]?.item;
    if (!best) return [];
    return [
      {
        role,
        size: Math.round(best.fontSize * 10) / 10,
        lineHeight: best.lineHeight
          ? Math.round((best.lineHeight / best.fontSize) * 100) / 100
          : null,
        weight: best.fontWeight,
        letterSpacing: sanitize(best.letterSpacing, 16),
        transform: sanitize(best.textTransform, 16),
      },
    ];
  };
  // The space a heading takes up says more than how often its style is used.
  const ink = (e: CapturedElement) => characters(e) * e.fontSize ** 2;
  // Logos and screen reader titles are often marked up as an h1.
  const display = (e: CapturedElement) =>
    bodySize === undefined || e.fontSize > bodySize * 1.1;
  let limit = Infinity;
  const headings = ["h1", "h2", "h3", "h4"].flatMap((tag) => {
    const all = content(elements).filter((e) => e.tag === tag);
    const own = tag === "h1" ? home.filter((e) => e.tag === tag) : [];
    const matches =
      [own.filter(display), all.filter(display), own, all].find(
        (list) => list.length,
      ) ?? [];
    const found = step(
      tag,
      matches.filter((e) => e.fontSize <= limit),
      ink,
    );
    if (found[0] && matches.some(display)) limit = found[0].size + 0.1;
    return found;
  });
  return [
    ...headings,
    ...step(
      "body",
      (prose.length ? prose : texts).filter((e) => e.fontSize === bodySize),
    ),
    ...step(
      "small",
      texts.filter((e) => bodySize !== undefined && e.fontSize < bodySize),
    ),
    ...step(
      "button",
      elements.filter((e) => e.kind === "button" && e.labelled !== false),
      () => 1,
    ),
  ];
}

function families(elements: CapturedElement[]) {
  const isCode = (e: CapturedElement) => /^(code|pre|kbd|samp)$/.test(e.tag);
  const texts = content(elements).filter((e) => e.hasText);
  const prose = texts.filter((e) => !isCode(e) && !/^h[1-6]$/.test(e.tag));
  const headings = content(elements).filter((e) => /^h[1-3]$/.test(e.tag));
  const pick = (role: "body" | "heading" | "mono", list: CapturedElement[]) => {
    const names = stackNames(
      tally(list, (e) => e.fontFamily, characters)[0]?.item.fontFamily ?? "",
    );
    return names[0]
      ? [{ role, name: names[0], stack: stackValue(names, role) }]
      : [];
  };
  return [
    ...pick("body", prose.length ? prose : texts),
    ...pick("heading", headings.length ? headings : texts),
    ...pick("mono", texts.filter(isCode)),
  ];
}

function spacing(elements: CapturedElement[], viewport: number) {
  const values = elements
    .flatMap((e) => [...e.padding, ...e.margin, e.gap])
    // One and two pixels adjust an edge. They are not steps of a scale.
    .filter((value) => value > 2 && value <= 200);
  const share = (unit: number) =>
    values.filter((value) => value % unit === 0).length / (values.length || 1);
  const base =
    share(8) > 0.75 ? 8 : share(4) > 0.6 ? 4 : share(5) > 0.6 ? 5 : 2;
  const steps = tally(values, String, (value) => (value % base ? 0.4 : 1)).map(
    ({ item }) => item,
  );
  const scale = [
    ...new Set([
      ...steps.slice(0, 10),
      // Section spacing is rare next to control padding but defines the layout.
      ...steps.filter((value) => value >= 48).slice(0, 2),
    ]),
  ].sort((a, b) => a - b);
  const vertical = (list: CapturedElement[]) =>
    list
      .filter(
        (e) =>
          !e.chrome &&
          e.height > 200 &&
          (e.padding[0]! >= 24 || e.padding[2]! >= 24),
      )
      .map((e) => Math.max(e.padding[0]!, e.padding[2]!));
  const contained = elements.filter(
    (e) =>
      e.width > viewport * 0.45 &&
      e.width < viewport * 0.96 &&
      e.height > 80 &&
      Math.abs(e.x - (viewport - e.x - e.width)) <= 4,
  );
  const sections = vertical(elements.filter((e) => e.width >= viewport * 0.9));
  const containers = contained.map((e) => e.width);
  const header =
    elements.find((e) => e.kind === "header") ??
    elements.find((e) => e.kind === "navigation");
  return {
    base,
    scale,
    gap: median(elements.map((e) => e.gap).filter((gap) => gap > 0)),
    sectionPadding: median(sections.length ? sections : vertical(contained)),
    // The widest of the common centered widths is the page container.
    containerWidth: containers.length ? Math.max(...top(containers, 3)) : null,
    columns: top(
      elements.map((e) => e.columns).filter((n) => n >= 2 && n <= 12),
      4,
    ),
    grid: elements.filter((e) => e.display.includes("grid")).length,
    flex: elements.filter((e) => e.display.includes("flex")).length,
    header: header
      ? { position: header.position, height: header.height }
      : null,
  };
}

const isRing = (shadow: string) =>
  splitCss(shadow).every((layer) => ringLayer.test(layer));

function shape(elements: CapturedElement[]): SiteDna["shape"] {
  const radius = (matches: (e: CapturedElement) => boolean) =>
    top(
      elements.filter(matches).map((e) => e.radius),
      1,
    )[0];
  // A line along one side leaves the corners as invisible as no border does.
  const drawn = (e: CapturedElement) =>
    e.background !== "" || (e.border > 0 && !e.borderSide) || e.gradient !== "";
  const button = (e: CapturedElement) =>
    e.kind === "button" && e.labelled !== false && drawn(e);
  const visible = elements.map((e) => visibleShadow(e.shadow)).filter(Boolean);
  const shadows = visible.filter((shadow) => !isRing(shadow));
  const bordered =
    elements.filter((e) => e.border > 0).length +
    visible.length -
    shadows.length;
  const radii = top(
    elements.map((e) => e.radius).filter((r) => r > 0 && r < 999),
    5,
  );
  // The page's own buttons say more than the many small ones in navigation.
  const controlRadius =
    radius((e) => button(e) && !e.chrome) ??
    radius(button) ??
    radius((e) => e.kind === "input" && drawn(e)) ??
    radius((e) => e.kind === "button" || e.kind === "input") ??
    0;
  const pill = controlRadius >= 999;
  return {
    cardRadius: Math.min(
      radius((e) => e.kind === "card") ??
        (pill ? (radii[0] ?? 0) : controlRadius),
      48,
    ),
    radii: radii.sort((a, b) => a - b),
    controlRadius: Math.min(controlRadius, 999),
    pill,
    shadows: top(shadows, 4)
      .map((value) => cssText(value, 600))
      .filter(Boolean),
    depth:
      shadows.length >= 3
        ? bordered >= shadows.length
          ? "borders-and-shadows"
          : "shadows"
        : bordered >= 3
          ? "borders"
          : "flat",
    backdropBlur: elements.some((e) => e.blur),
  };
}

const textRoles: ColorRole[] = [
  "text",
  "muted",
  "accent",
  "accent-alt",
  "accent-text",
  "background",
  "surface",
  "border",
];
const fillRoles: ColorRole[] = [
  "background",
  "surface",
  "accent",
  "accent-alt",
  "border",
  "muted",
  "text",
];
const buttonRoles: ColorRole[] = ["accent", ...fillRoles];
const borderRoles: ColorRole[] = ["border", "accent", ...fillRoles];

/** Works out what frameworks leave to the browser, such as calc(2px + 0px). */
const simplify = (value: string) =>
  tidyColors(value)
    .replace(/(^|[\s(,-])\.(?=\d)/g, "$10.")
    .replace(
      /calc\(\s*(-?[\d.]+)(px|r?em|%)\s*([+*])\s*(-?[\d.]+)(px|r?em|%)?\s*\)/g,
      (found, a: string, unit: string, sign: string, b: string, other) =>
        sign === "*" && !other
          ? `${Number((Number(a) * Number(b)).toFixed(4))}${unit}`
          : sign === "+" && other === unit
            ? `${Number(a) + Number(b)}${unit}`
            : found,
    )
    .replace(
      /color-mix\(in \w+,\s*([^\s,()]+|\w+\([^()]*\))\s+([\d.]+)%,\s*transparent\)/g,
      (found, color: string, share: string) => {
        const known = parseColor(color);
        if (!known) return found;
        const alpha = known.alpha * (Number(share) / 100);
        return tidyColors(
          `rgba(${[1, 3, 5].map((at) => parseInt(known.hex.slice(at, at + 2), 16)).join(", ")}, ${alpha})`,
        );
      },
    );

type StateRule = SiteDna["components"]["states"][number];
const cleanStates = (states: StateRule[]) =>
  states.flatMap(({ state, selector, declarations }) => {
    const safe = cssText(
      splitCss(simplify(declarations), ";")
        .flatMap((declaration) => {
          // Values of variables are already filled in where they are used.
          if (declaration.startsWith("--")) return [];
          if (!declaration.startsWith("box-shadow:")) return declaration;
          const shadow = declaration.slice(11).trim();
          if (shadow === "none") return declaration;
          return visibleShadow(shadow).replace(/^(?=.)/, "box-shadow: ") || [];
        })
        .join("; "),
      1500,
    );
    const name = cssText(selector, 320);
    return safe && name ? [{ state, selector: name, declarations: safe }] : [];
  });

/** Describes each component's look, naming colors by role so they can move. */
export function groupComponents(
  elements: CapturedElement[],
  colors: DnaColor[],
) {
  // One value can have several roles. The property says which one is meant.
  const token = (value: string, order: ColorRole[]) => {
    const hex = value ? normalizeColor(value) : null;
    if (!hex) return "transparent";
    const role = order.find((name) =>
      colors.some((c) => c.role === name && c.hex === hex),
    );
    return role ? `var(--color-${role})` : hex;
  };
  const describe = (e: CapturedElement) => {
    const [t, r, b, l] = e.padding as [number, number, number, number];
    const background = token(
      e.background,
      e.kind === "button" ? buttonRoles : fillRoles,
    );
    const style: Record<string, string> = {
      background:
        (background === "transparent" && cssText(e.gradient ?? "", 400)) ||
        background,
      color: token(
        e.color,
        background === "var(--color-accent)"
          ? ["accent-text", ...textRoles]
          : textRoles,
      ),
      padding:
        t === b && r === l ? `${t}px ${r}px` : `${t}px ${r}px ${b}px ${l}px`,
      "font-size": `${Math.round(e.fontSize)}px`,
      "font-weight": String(e.fontWeight),
      "border-radius": e.radius >= 999 ? "9999px" : `${e.radius}px`,
      [e.borderSide ? `border-${e.borderSide}` : "border"]: e.border
        ? `${e.border}px solid ${token(e.borderColor, borderRoles)}`
        : "none",
    };
    const shadow = cssText(visibleShadow(e.shadow), 600);
    if (shadow) style["box-shadow"] = shadow;
    if (e.textTransform !== "none")
      style["text-transform"] = sanitize(e.textTransform, 16);
    return style;
  };
  const found = elements.filter((e) => e.kind);
  return tally(found, (e) => e.kind).map(({ item: { kind }, count }) => {
    const variants = tally(
      found
        .filter((e) => e.kind === kind)
        .map((e) => ({
          style: describe(e),
          states: e.states && cleanStates(e.states),
          labelled: e.labelled !== false,
          height: e.height,
        })),
      ({ style, states }) =>
        JSON.stringify([style, states?.map((s) => [s.state, s.declarations])]),
    );
    // The filled button people should press comes first, then the common ones.
    const rank = ({ item }: (typeof variants)[number]) =>
      !item.labelled
        ? 0
        : kind === "button" && item.style.background === "var(--color-accent)"
          ? 2
          : 1;
    return {
      kind,
      count,
      variants: variants
        .sort((a, b) => rank(b) - rank(a))
        .slice(0, 8)
        .map(({ item: { style, states, height }, count: uses }) => ({
          count: uses,
          style: ["button", "input", "tab", "badge", "header"].includes(kind)
            ? { ...style, height: `${height}px` }
            : style,
          ...(states ? { states } : {}),
        })),
    };
  });
}

/** Rules seen on real components come first, then others from the stylesheet. */
function interactionStates(
  elements: CapturedElement[],
  css: CssFacts,
  variables: Record<string, string>,
) {
  const seen = tally(
    cleanStates(elements.flatMap((e) => e.states ?? [])),
    (s) => `${s.state}|${s.declarations}`,
  ).map(({ item }) => item);
  const written = cleanStates(
    css.states.map((rule) => ({
      ...rule,
      declarations: splitCss(rule.declarations, ";")
        .filter((declaration) => !declaration.startsWith("--"))
        .flatMap(
          (declaration) => resolveVariables(declaration, variables) ?? [],
        )
        .join("; "),
    })),
  );
  return [
    "hover",
    "focus-visible",
    "focus",
    "active",
    "disabled",
    "checked",
  ].flatMap((state) => {
    const own = seen.filter((s) => s.state === state).slice(0, 6);
    const listed = new Set(own.map((s) => s.declarations));
    return [
      ...own,
      ...written
        .filter((s) => s.state === state && !listed.has(s.declarations))
        .slice(0, Math.max(0, 3 - own.length)),
    ];
  });
}

function motion(elements: CapturedElement[], css: CssFacts) {
  const transitions = elements.flatMap((e) => e.transition ?? []);
  const durations = transitions.flatMap((t) =>
    splitCss(t.duration)
      .map((value) =>
        Math.round(parseFloat(value) * (value.endsWith("ms") ? 1 : 1000)),
      )
      .filter((value) => value > 0),
  );
  const list = (values: string[], max: number) =>
    top(values, max)
      .map((value) => cssText(value, 120))
      .filter(Boolean);
  const playing = list(
    elements.flatMap((e) => splitCss(e.animation ?? "")),
    12,
  );
  return {
    // The most common value first, which becomes the default token.
    durations: top(durations, 4),
    easings: list(
      transitions.flatMap((t) => splitCss(t.easing)),
      3,
    ),
    properties: list(
      transitions
        .flatMap((t) => splitCss(t.property))
        .filter((name) => !name.startsWith("--")),
      6,
    ),
    keyframes: [...new Set([...playing, ...css.keyframes])].slice(0, 20),
    reducedMotion: css.reducedMotion,
  };
}

/** The root's custom properties, the ones the stylesheets read most first. */
function rootVariables(pages: PageSample[], css: CssFacts) {
  const known: Record<string, string> = {};
  for (const source of [
    ...pages.map((page) => page.captures[0]?.variables ?? {}),
    css.variables,
  ])
    for (const [name, value] of Object.entries(source)) known[name] ??= value;
  const entries = Object.entries(known).flatMap(([name, value]) => {
    const text = cssText(resolveVariables(value, known) ?? "", 200);
    return text && /^--[\w-]{1,80}$/.test(name) ? [[name, text] as const] : [];
  });
  return {
    all: Object.fromEntries(entries),
    listed: Object.fromEntries(
      entries
        .map((entry) => ({ entry, uses: css.variableUses.get(entry[0]) ?? 0 }))
        .sort((a, b) => b.uses - a.uses)
        .slice(0, 80)
        .map(({ entry }) => entry),
    ),
  };
}

/** Writes runs of the same section once, with a count. */
const collapse = (sections: string[]) =>
  sections
    .reduce<[string, number][]>((runs, name) => {
      const last = runs.at(-1);
      if (last?.[0] === name) last[1]++;
      else runs.push([name, 1]);
      return runs;
    }, [])
    .map(([name, count]) => (count > 1 ? `${name} ×${count}` : name));

function viewportFacts(captures: PageCapture[]) {
  return captures.map((capture) => {
    const main = content(capture.elements);
    const size = (
      matches: (e: CapturedElement) => boolean,
      weight = characters,
    ) => {
      const best = tally(
        main.filter(matches),
        (e) => String(Math.round(e.fontSize)),
        weight,
      )[0]?.item.fontSize;
      return best === undefined ? null : Math.round(best);
    };
    const heading = (tag: string) =>
      size(
        (e) => e.tag === tag,
        (e) => characters(e) * e.fontSize ** 2,
      );
    // Where most headings and paragraphs start is the edge of the content.
    const edge = top(
      main
        .filter(
          (e) =>
            /^(h[1-3]|p)$/.test(e.tag) &&
            e.x >= 0 &&
            e.x < capture.width * 0.25 &&
            e.width > capture.width * 0.3,
        )
        .map((e) => e.x),
      1,
    )[0];
    return {
      width: capture.width,
      headingSize: heading("h1") ?? heading("h2"),
      bodySize: size((e) => e.hasText && !/^h[1-6]$/.test(e.tag)),
      sidePadding: edge ?? null,
      maxColumns: capture.elements.reduce(
        // Grids beyond twelve tracks are decoration, not page columns.
        (most, e) => (e.columns <= 12 ? Math.max(most, e.columns) : most),
        1,
      ),
      navLinks: capture.navLinks,
      menuButton: capture.menuButton,
      horizontalScroll: capture.scrollWidth > capture.width + 2,
    };
  });
}

function voice(captures: PageCapture[]): SiteDna["voice"] {
  const unique = (values: string[], max: number) =>
    [...new Set(values.map((v) => sanitize(v)).filter(Boolean))].slice(0, max);
  const headlines = unique(
    captures.flatMap((c) => c.headlines),
    10,
  );
  const actions = unique(
    captures.flatMap((c) => c.actions),
    12,
  );
  const casing = tally(
    [...headlines, ...actions].map((text) => {
      const words = text.split(" ").filter((w) => /^[a-z]/i.test(w));
      if (!words.length) return "mixed" as const;
      if (text === text.toUpperCase()) return "upper" as const;
      if (text === text.toLowerCase()) return "lower" as const;
      const capitals = words.filter((w) => /^[A-Z]/.test(w)).length;
      return words.length >= 2 && capitals / words.length > 0.7
        ? ("title" as const)
        : ("sentence" as const);
    }),
  )[0]?.item;
  const prose = captures.flatMap((c) => c.paragraphs).join(" ");
  const sentences = prose.split(/[.!?]+\s/).filter((s) => s.trim());
  const you = (prose.match(/\b(you|your)\b/gi) ?? []).length;
  const we = (prose.match(/\b(we|our|us)\b/gi) ?? []).length;
  return {
    headlines,
    actions,
    casing: casing ?? "mixed",
    wordsPerSentence: sentences.length
      ? Math.round(prose.split(/\s+/).length / sentences.length)
      : 0,
    person:
      you + we === 0
        ? "neutral"
        : you > we * 2
          ? "you"
          : we > you * 2
            ? "we"
            : "both",
  };
}

function accessibility(
  captures: PageCapture[],
  focusStyles: boolean,
): SiteDna["accessibility"] {
  let checked = 0;
  let failures = 0;
  for (const element of captures.flatMap((c) => c.elements)) {
    if (!element.hasText || element.overImage) continue;
    const front = normalizeColor(element.color);
    const back = normalizeColor(element.backdrop);
    if (!front || !back) continue;
    checked++;
    const large =
      element.fontSize >= 24 ||
      (element.fontSize >= 18.66 && element.fontWeight >= 700);
    if (contrast(front, back) < (large ? 3 : 4.5)) failures++;
  }
  return {
    contrastChecked: checked,
    contrastFailures: failures,
    focusStyles,
    images: captures.reduce((sum, c) => sum + c.images, 0),
    imagesMissingAlt: captures.reduce((sum, c) => sum + c.imagesMissingAlt, 0),
    landmarks: [...new Set(captures.flatMap((c) => c.landmarks))],
  };
}

/** Turns the captures of a site into its design DNA. */
export function analyzeSite(input: AnalyzeInput): SiteDna {
  const desktop = input.pages.flatMap((page) => page.captures.slice(0, 1));
  const home = input.pages[0];
  const first = desktop[0];
  if (!home || !first) throw new Error("No pages were captured.");
  const elements = desktop.flatMap((capture) => capture.elements);
  const narrow = input.pages.flatMap((page) =>
    page.captures.slice(1).filter((c) => c.width < 600),
  );
  const colors = colorRolesFrom(elements);
  const variables = rootVariables(input.pages, input.css);
  const states = interactionStates(elements, input.css, variables.all);
  const layout = spacing(elements, first.width);
  const surfaces = shape(elements);
  const viewports = viewportFacts(home.captures);
  return siteDnaSchema.parse({
    schemaVersion: "1",
    decisions: inferDecisions(input.pages, colors, layout, surfaces, viewports),
    sourceUrl: input.sourceUrl,
    title: sanitize(first.title, 120) || new URL(input.sourceUrl).hostname,
    description: sanitize(first.description, 240),
    capturedAt: new Date().toISOString(),
    themes: input.themes,
    color: {
      colors,
      gradients: top(elements.map((e) => e.gradient).filter(Boolean), 4)
        .map((value) => cssText(value, 600))
        .filter(Boolean),
      dark: input.dark ? colorRolesFrom(input.dark.elements) : null,
    },
    typography: {
      families: families(elements),
      scale: typeScale(elements, first.elements),
      mobileScale: typeScale(
        narrow.flatMap((c) => c.elements),
        home.captures.at(-1)?.elements ?? [],
      ),
      weights: tally(
        elements.filter((e) => e.hasText),
        (e) => String(e.fontWeight),
        characters,
      )
        .slice(0, 4)
        .map(({ item }) => item.fontWeight)
        .sort((a, b) => a - b),
    },
    spacing: layout,
    shape: surfaces,
    components: {
      components: groupComponents(elements, colors),
      states,
      breakpoints:
        home.captures.length > 1
          ? home.captures.map(({ width }) => ({
              width,
              components: groupComponents(
                input.pages
                  .filter((page) => page.captures.length > 1)
                  .flatMap(
                    (page) =>
                      page.captures.find((c) => c.width === width)?.elements ??
                      [],
                  ),
                colors,
              ),
            }))
          : [],
    },
    motion: motion(elements, input.css),
    responsive: {
      breakpoints: input.css.breakpoints,
      fluidType: input.css.fluidType,
      containerQueries: input.css.containerQueries,
      viewports,
    },
    voice: voice(desktop),
    accessibility: accessibility(
      desktop,
      input.css.focusStyles ||
        states.some(
          ({ state, declarations }) =>
            state.startsWith("focus") &&
            !/^outline(-\w+)?: (none|0)[^;]*$/.test(declarations),
        ),
    ),
    variables: variables.listed,
    pages: input.pages.map(({ path, captures }) => ({
      path: path.replace(/[\s`<>|]/g, "").slice(0, 120) || "/",
      title: sanitize(captures[0]?.title ?? "", 120),
      sections: collapse(captures[0]?.sections ?? []),
    })),
    coverage: input.coverage,
    screenshots: input.screenshots,
    provenance: null,
  });
}
