/** A small, tolerant reader for the parts of a stylesheet computed styles hide. */
export interface CssFacts {
  breakpoints: number[];
  variables: Record<string, string>;
  states: { state: string; selector: string; declarations: string }[];
  keyframes: string[];
  reducedMotion: boolean;
  darkScheme: boolean;
  fluidType: boolean;
  containerQueries: boolean;
}

const safe = (value: string, max: number) =>
  value
    .replace(/[\u0000-\u001f`<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

export function readCss(css: string): CssFacts {
  const source = css.slice(0, 3_000_000).replace(/\/\*[\s\S]*?\*\//g, "");
  const widths = new Map<number, number>();
  const variables: Record<string, string> = {};
  const states = new Map<string, CssFacts["states"][number]>();
  const keyframes = new Set<string>();
  let reducedMotion = false;
  let darkScheme = false;
  let containerQueries = false;
  let fluidType = false;

  const stack: string[] = [];
  let start = 0;
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (char === "{") {
      const prelude = source.slice(start, index).split(";").pop()!.trim();
      stack.push(prelude);
      start = index + 1;
      if (prelude.startsWith("@media")) {
        if (prelude.includes("prefers-reduced-motion")) reducedMotion = true;
        if (/prefers-color-scheme:\s*dark/.test(prelude)) darkScheme = true;
        for (const match of prelude.matchAll(
          /(?:(?:min|max)-width\s*:|width\s*[<>]=?)\s*([\d.]+)(px|em|rem)/g,
        )) {
          const value = Number(match[1]) * (match[2] === "px" ? 1 : 16);
          // 767px and 768px describe the same breakpoint.
          const width = Math.round(value % 10 === 9 ? value + 1 : value);
          if (width >= 320 && width <= 2000)
            widths.set(width, (widths.get(width) ?? 0) + 1);
        }
      } else if (prelude.startsWith("@container")) containerQueries = true;
      else if (/^@(-webkit-)?keyframes/.test(prelude))
        keyframes.add(safe(prelude.split(/\s+/)[1] ?? "", 40));
    } else if (char === "}") {
      const body = source.slice(start, index);
      const selector = stack.pop() ?? "";
      start = index + 1;
      if (!selector || selector.startsWith("@")) continue;
      if (/(^|;)\s*font-size\s*:\s*clamp\(/.test(body)) fluidType = true;
      if (/(^|,)\s*(:root|html)\b/.test(selector))
        for (const match of body.matchAll(/(--[\w-]{1,60})\s*:\s*([^;}]+)/g)) {
          if (Object.keys(variables).length >= 80) break;
          variables[match[1]!] ??= safe(match[2]!, 100);
        }
      const state = /:(hover|focus-visible|focus|active|disabled)\b/.exec(
        selector,
      )?.[1];
      if (state && states.size < 400) {
        const declarations = safe(body, 200);
        if (declarations)
          states.set(`${state}|${declarations}`, {
            state,
            selector: safe(selector, 100),
            declarations,
          });
      }
    } else if (char === ";" && stack.length === 0) start = index + 1;
  }

  // Keep the breakpoints the stylesheet leans on most.
  const breakpoints = [...widths]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([width]) => width)
    .sort((a, b) => a - b);
  const perState = new Map<string, number>();
  return {
    breakpoints,
    variables,
    states: [...states.values()].filter(({ state }) => {
      const count = (perState.get(state) ?? 0) + 1;
      perState.set(state, count);
      return count <= 6;
    }),
    keyframes: [...keyframes].filter(Boolean).slice(0, 20),
    reducedMotion,
    darkScheme,
    fluidType,
    containerQueries,
  };
}
