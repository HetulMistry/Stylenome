import { normalizeColor } from "@stylenome/intelligence";
import type { CapturedElement, PageCapture } from "./collect.js";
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
  coverage: SiteDna["coverage"];
  screenshots: SiteDna["screenshots"];
}

/** Counts values and returns them most frequent first. */
function tally<T>(items: Iterable<T>, key: (item: T) => string = String) {
  const map = new Map<string, { item: T; count: number }>();
  for (const item of items) {
    const id = key(item);
    const entry = map.get(id) ?? { item, count: 0 };
    entry.count++;
    map.set(id, entry);
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
}
const top = <T>(items: Iterable<T>, max: number) =>
  tally(items)
    .slice(0, max)
    .map(({ item }) => item);
const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/** Strips anything that could break out of the Markdown the DNA file is made of. */
export const sanitize = (value: string, max = 90) =>
  value
    .replace(/[\u0000-\u001f\u200b-\u200f\u2028-\u202e`<>*_#|[\]{}\\"]/g, " ")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [
    number,
    number,
  ];
  return (high + 0.05) / (low + 0.05);
};
export const chroma = (hex: string) => {
  const channels = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return (Math.max(...channels) - Math.min(...channels)) / 255;
};
const isColorful = (hex: string) => chroma(hex) > 0.25;

/** Gives the measured colors the jobs they do on the page. */
export function colorRolesFrom(elements: CapturedElement[]): DnaColor[] {
  const areas = new Map<string, number>();
  const texts = new Map<string, number>();
  const borders = new Map<string, number>();
  const actions = new Map<string, number>();
  const links = new Map<string, number>();
  const uses = new Map<string, number>();
  const add = (map: Map<string, number>, value: string, weight: number) => {
    const hex = value ? normalizeColor(value) : null;
    if (!hex) return;
    map.set(hex, (map.get(hex) ?? 0) + weight);
    uses.set(hex, (uses.get(hex) ?? 0) + 1);
  };
  for (const element of elements) {
    if (element.background)
      add(areas, element.background, element.width * element.height);
    // A page without a background of its own shows the browser's white.
    else if (element.tag === "body")
      add(areas, "rgb(255, 255, 255)", element.width * element.height);
    // Links and buttons have their own colors, which are not the body text's.
    if (element.hasText && element.tag !== "a" && element.kind !== "button")
      add(texts, element.color, 1);
    if (element.borderColor) add(borders, element.borderColor, 1);
    if (element.kind === "button" && element.background)
      add(actions, element.background, 1);
    if (element.tag === "a" && element.hasText && !element.background)
      add(links, element.color, 1);
  }
  const ranked = (map: Map<string, number>) =>
    [...map].sort((a, b) => b[1] - a[1]).map(([hex]) => hex);
  const roles = new Map<string, ColorRole>();
  const assign = (hex: string | undefined, role: ColorRole) => {
    if (hex && !roles.has(hex)) roles.set(hex, role);
  };
  const background = ranked(areas)[0] ?? "#ffffff";
  assign(background, "background");
  // A filled button says more about the accent than any number of links.
  const accent =
    ranked(actions).find((hex) => hex !== background && isColorful(hex)) ??
    ranked(links).find(isColorful) ??
    ranked(texts).find(isColorful) ??
    ranked(areas).find(isColorful) ??
    ranked(actions).find((hex) => hex !== background);
  assign(
    ranked(texts).find(
      (hex) => hex !== accent && contrast(hex, background) >= 4.5,
    ),
    "text",
  );
  assign(accent, "accent");
  if (accent) {
    const onAccent = elements
      .filter((e) => e.hasText && normalizeColor(e.backdrop) === accent)
      .map((e) => normalizeColor(e.color))
      .filter((hex): hex is string => hex !== null);
    assign(top(onAccent, 1)[0], "accent-text");
  }
  assign(
    ranked(areas).find((hex) => !isColorful(hex) && !roles.has(hex)),
    "surface",
  );
  assign(
    ranked(texts).find((hex) => !isColorful(hex) && !roles.has(hex)),
    "muted",
  );
  assign(
    ranked(borders).find((hex) => !roles.has(hex)),
    "border",
  );
  assign(
    [
      ...ranked(actions),
      ...ranked(links),
      ...ranked(areas),
      ...ranked(texts),
    ].find((hex) => isColorful(hex) && !roles.has(hex)),
    "accent-alt",
  );
  const entry = (hex: string, role: ColorRole) => ({
    hex,
    role,
    uses: uses.get(hex) ?? 0,
  });
  return [
    ...[...roles].map(([hex, role]) => entry(hex, role)),
    ...ranked(uses)
      .filter((hex) => !roles.has(hex))
      .slice(0, 8)
      .map((hex) => entry(hex, "other")),
  ];
}

/** Drops the invisible layers utility frameworks stack into every shadow. */
export const visibleShadow = (value: string) =>
  value
    .split(/,(?![^(]*\))/)
    .map((layer) => layer.trim())
    .filter(
      (layer) =>
        layer &&
        !/rgba\([^)]*,\s*0\)|\/\s*0\)/.test(layer) &&
        /[1-9]/.test(
          layer.replace(/(rgba?|hsla?|oklab|oklch|color)\([^)]*\)/, ""),
        ),
    )
    .join(", ");

const genericFamily =
  /^(serif|sans-serif|monospace|system-ui|ui-[\w-]+|cursive|-apple-system|BlinkMacSystemFont)$/i;
const stackNames = (stack: string) =>
  stack
    .split(",")
    .slice(0, 5)
    .map((part) =>
      part
        .replace(/["'`;<>{}|\\*]/g, "")
        .trim()
        .slice(0, 60),
    )
    .filter(Boolean);
const stackValue = (stack: string) =>
  stackNames(stack)
    .map((name) => (genericFamily.test(name) ? name : `'${name}'`))
    .join(", ");

/** The home page sets the display size. Inner pages repeat smaller headings. */
function typeScale(
  elements: CapturedElement[],
  home: CapturedElement[],
): TypeStep[] {
  const texts = elements.filter((element) => element.hasText);
  const bodySize = top(
    texts.map((e) => e.fontSize),
    1,
  )[0];
  const step = (role: string, matches: CapturedElement[]) => {
    const best = tally(
      matches,
      (e) => `${e.fontSize}|${e.fontWeight}|${e.textTransform}`,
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
  return [
    ...["h1", "h2", "h3", "h4"].flatMap((tag) => {
      const own = home.filter((e) => e.tag === tag);
      return step(
        tag,
        tag === "h1" && own.length
          ? own
          : elements.filter((e) => e.tag === tag),
      );
    }),
    ...step(
      "body",
      texts.filter((e) => e.fontSize === bodySize),
    ),
    ...step(
      "small",
      texts.filter((e) => bodySize !== undefined && e.fontSize < bodySize),
    ),
    ...step(
      "button",
      elements.filter((e) => e.kind === "button"),
    ),
  ];
}

function families(elements: CapturedElement[]) {
  const texts = elements.filter((e) => e.hasText);
  const headings = elements.filter((e) => /^h[1-3]$/.test(e.tag));
  const code = texts.filter((e) => /^(code|pre|kbd|samp)$/.test(e.tag));
  const pick = (role: "body" | "heading" | "mono", list: CapturedElement[]) => {
    const stack = top(
      list.map((e) => e.fontFamily),
      1,
    )[0];
    const name = stack ? stackNames(stack)[0] : undefined;
    return stack && name ? [{ role, name, stack: stackValue(stack) }] : [];
  };
  return [
    ...pick("body", texts),
    ...pick("heading", headings.length ? headings : texts),
    ...pick("mono", code),
  ];
}

function spacing(elements: CapturedElement[], viewport: number) {
  const values = elements
    .flatMap((e) => [...e.padding, ...e.margin, e.gap])
    .filter((value) => value > 0 && value <= 200);
  const share = (unit: number) =>
    values.filter((value) => value % unit === 0).length / (values.length || 1);
  const base =
    share(8) > 0.75 ? 8 : share(4) > 0.6 ? 4 : share(5) > 0.6 ? 5 : 2;
  const sections = elements
    .filter(
      (e) =>
        e.width >= viewport * 0.9 &&
        e.height > 200 &&
        (e.padding[0]! >= 24 || e.padding[2]! >= 24),
    )
    .map((e) => Math.max(e.padding[0]!, e.padding[2]!));
  const containers = elements
    .filter(
      (e) =>
        e.width > viewport * 0.45 &&
        e.width < viewport * 0.96 &&
        e.height > 80 &&
        Math.abs(e.x - (viewport - e.x - e.width)) <= 4,
    )
    .map((e) => e.width);
  const header = elements.find(
    (e) => e.kind === "header" || e.kind === "navigation",
  );
  return {
    base,
    scale: top(values, 10).sort((a, b) => a - b),
    gap: median(elements.map((e) => e.gap).filter((gap) => gap > 0)),
    sectionPadding: median(sections),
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

function shape(elements: CapturedElement[]): SiteDna["shape"] {
  const radius = (kind: string) =>
    top(
      elements.filter((e) => e.kind === kind).map((e) => e.radius),
      1,
    )[0];
  const shadows = elements.map((e) => visibleShadow(e.shadow)).filter(Boolean);
  const bordered = elements.filter((e) => e.border > 0).length;
  const controlRadius = radius("button") ?? radius("input") ?? 0;
  return {
    radii: top(
      elements.map((e) => e.radius).filter((r) => r > 0 && r < 999),
      5,
    ).sort((a, b) => a - b),
    controlRadius: Math.min(controlRadius, 999),
    cardRadius: Math.min(radius("card") ?? controlRadius, 48),
    pill: controlRadius >= 999,
    shadows: top(shadows, 4).map((value) => sanitize(value, 200)),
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

/** Describes each component's look, naming colors by role so they can move. */
function components(elements: CapturedElement[], colors: DnaColor[]) {
  const roles = new Map(
    colors.filter((c) => c.role !== "other").map((c) => [c.hex, c.role]),
  );
  // A fill or outline is never "the text on the accent", even when both are white.
  const token = (value: string, property: "text" | "paint" = "paint") => {
    const hex = value ? normalizeColor(value) : null;
    if (!hex) return "transparent";
    const role = roles.get(hex);
    return role && (property === "text" || role !== "accent-text")
      ? `var(--color-${role})`
      : hex;
  };
  const describe = (e: CapturedElement) => {
    const [t, r, b, l] = e.padding as [number, number, number, number];
    const style: Record<string, string> = {
      background: token(e.background),
      color: token(e.color, "text"),
      padding:
        t === b && r === l ? `${t}px ${r}px` : `${t}px ${r}px ${b}px ${l}px`,
      "font-size": `${Math.round(e.fontSize)}px`,
      "font-weight": String(e.fontWeight),
      "border-radius": e.radius >= 999 ? "9999px" : `${e.radius}px`,
      border: e.border ? `${e.border}px solid ${token(e.borderColor)}` : "none",
    };
    const shadow = visibleShadow(e.shadow);
    if (shadow) style["box-shadow"] = sanitize(shadow, 200);
    if (["button", "input", "tab", "badge", "header"].includes(e.kind))
      style.height = `${e.height}px`;
    if (e.textTransform !== "none")
      style["text-transform"] = sanitize(e.textTransform, 16);
    return style;
  };
  const found = elements.filter((e) => e.kind);
  return tally(found, (e) => e.kind).map(({ item: { kind }, count }) => ({
    kind,
    count,
    variants: tally(
      found.filter((e) => e.kind === kind).map(describe),
      (style) =>
        [
          style.background,
          style.color,
          style.border,
          style["border-radius"],
          style["font-size"],
        ].join("|"),
    )
      .slice(0, 3)
      .map(({ item, count: uses }) => ({ count: uses, style: item })),
  }));
}

function motion(elements: CapturedElement[], css: CssFacts) {
  const transitions = elements.flatMap((e) => e.transition ?? []);
  // Commas inside cubic-bezier() do not separate values.
  const list = (value: string) =>
    value.split(/,(?![^(]*\))/).map((part) => part.trim());
  const durations = transitions.flatMap((t) =>
    list(t.duration)
      .map((value) =>
        Math.round(parseFloat(value) * (value.endsWith("ms") ? 1 : 1000)),
      )
      .filter((value) => value > 0),
  );
  return {
    durations: top(durations, 4).sort((a, b) => a - b),
    easings: top(
      transitions.flatMap((t) => list(t.easing)),
      3,
    ).map((v) => sanitize(v, 60)),
    properties: top(
      transitions.flatMap((t) => list(t.property)),
      6,
    ).map((v) => sanitize(v, 40)),
    keyframes: css.keyframes.map((v) => sanitize(v, 40)).filter(Boolean),
    reducedMotion: css.reducedMotion,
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
    const size = (matches: (e: CapturedElement) => boolean) =>
      top(
        capture.elements.filter(matches).map((e) => Math.round(e.fontSize)),
        1,
      )[0] ?? null;
    const gutters = capture.elements
      .filter(
        (e) =>
          e.hasText &&
          e.width > capture.width * 0.6 &&
          /^(h[1-3]|p)$/.test(e.tag),
      )
      .map((e) => e.x);
    return {
      width: capture.width,
      headingSize: size((e) => e.tag === "h1") ?? size((e) => e.tag === "h2"),
      bodySize: size((e) => e.hasText),
      sidePadding: gutters.length ? Math.max(0, Math.min(...gutters)) : null,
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
    if (!element.hasText || element.gradient) continue;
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
  return siteDnaSchema.parse({
    schemaVersion: "1",
    sourceUrl: input.sourceUrl,
    title: sanitize(first.title, 120) || new URL(input.sourceUrl).hostname,
    description: sanitize(first.description, 240),
    capturedAt: new Date().toISOString(),
    color: {
      colors,
      gradients: top(elements.map((e) => e.gradient).filter(Boolean), 4).map(
        (value) => sanitize(value, 200),
      ),
      dark: input.dark ? colorRolesFrom(input.dark.elements) : null,
    },
    typography: {
      families: families(elements),
      scale: typeScale(elements, first.elements),
      mobileScale: typeScale(
        narrow.flatMap((c) => c.elements),
        home.captures.at(-1)?.elements ?? [],
      ),
      weights: top(
        elements.filter((e) => e.hasText).map((e) => e.fontWeight),
        4,
      ).sort((a, b) => a - b),
    },
    spacing: spacing(elements, first.width),
    shape: shape(elements),
    components: {
      components: components(elements, colors),
      states: input.css.states,
    },
    motion: motion(elements, input.css),
    responsive: {
      breakpoints: input.css.breakpoints,
      fluidType: input.css.fluidType,
      containerQueries: input.css.containerQueries,
      viewports: viewportFacts(home.captures),
    },
    voice: voice(desktop),
    accessibility: accessibility(
      desktop,
      input.css.states.some(({ state }) => state.startsWith("focus")),
    ),
    variables: input.css.variables,
    pages: input.pages.map(({ path, captures }) => ({
      path: sanitize(path.replace(/_/g, "-"), 120) || "/",
      title: sanitize(captures[0]?.title ?? "", 120),
      sections: collapse(captures[0]?.sections ?? []),
    })),
    coverage: input.coverage,
    screenshots: input.screenshots,
    provenance: null,
  });
}
