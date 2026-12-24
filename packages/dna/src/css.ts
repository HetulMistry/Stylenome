/** A small, tolerant reader for the parts of a stylesheet computed styles hide. */
export interface CssFacts {
  breakpoints: number[];
  variables: Record<string, string>;
  variableUses: Map<string, number>;
  states: { state: string; selector: string; declarations: string }[];
  keyframes: string[];
  focusStyles: boolean;
  reducedMotion: boolean;
  fluidType: boolean;
  containerQueries: boolean;
}

/** Keeps scraped CSS from leaving the code block or rule it is printed in. */
export const cssText = (value: string, max: number) => {
  const text = value
    .replace(/https?:\/\/[^\s)"']+/gi, "")
    .replace(/[\u0000-\u001f\u200b-\u200f\u2028-\u202e`<>{}|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text.length <= max ? text : "";
};

/** Splits a CSS list. Separators inside brackets and quotes do not count. */
export function splitCss(value: string, separator = ",") {
  const parts: string[] = [];
  let depth = 0;
  let quote = "";
  let from = 0;
  for (let i = 0; i < value.length; i++) {
    const char = value[i]!;
    if (char === "\\") i++;
    else if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "(" || char === "[") depth++;
    else if (char === ")" || char === "]") depth--;
    else if (char === separator && depth <= 0) {
      parts.push(value.slice(from, i));
      from = i + 1;
    }
  }
  parts.push(value.slice(from));
  return parts.map((part) => part.trim()).filter(Boolean);
}

/** Replaces var() with known values. Null when one of them is unknown. */
export function resolveVariables(
  value: string,
  variables: Record<string, string>,
): string | null {
  for (let round = 0; round < 24; round++) {
    const at = value.lastIndexOf("var(");
    if (at < 0) return value.trim();
    let depth = 1;
    let end = at + 4;
    for (; end < value.length && depth; end++)
      depth += value[end] === "(" ? 1 : value[end] === ")" ? -1 : 0;
    if (depth) return null;
    const [name = "", ...fallback] = splitCss(value.slice(at + 4, end - 1));
    const known =
      (Object.hasOwn(variables, name) ? variables[name] : undefined) ??
      fallback.join(", ");
    if (!known) return null;
    // A variable is a separate word, even where minified CSS drops the space.
    const before = value.slice(0, at);
    const after = value.slice(end);
    value =
      before +
      (/[\w%)]$/.test(before) ? " " : "") +
      known +
      (/^[\w#-]/.test(after) ? " " : "") +
      after;
    if (value.length > 4000) return null;
  }
  return null;
}

/** Consent banners and widgets bring their own stylesheets. */
const foreign =
  /fides|onetrust|optanon|cookiebot|cybot|usercentrics|didomi|osano|termly|truste|cky-|cc-window|cookie-?(consent|banner|notice)|qc-cmp|recaptcha|intercom|hubspot|hs-eu/i;
const rootSelector =
  /^(:root|html|body|:host|:where\(:root\))(\.light|\[data-[\w-]+=["']?light["']?\]|:not\([^)]*dark[^)]*\))?$/;

/** The width a query turns on. 767px and 767.98px both mean 768px. */
function breakpoint(value: number, upper: boolean) {
  const round = (width: number) => width % 8 === 0 || width % 10 === 0;
  if (upper && !Number.isInteger(value)) return Math.ceil(value);
  const width = Math.round(value);
  if (round(width)) return width;
  if (upper) return round(width + 1) ? width + 1 : width;
  return round(width - 1) ? width - 1 : width;
}

function mediaWidths(query: string) {
  const widths: number[] = [];
  const add = (amount: string, unit: string, upper: boolean) => {
    const width = breakpoint(Number(amount) * (unit === "px" ? 1 : 16), upper);
    if (width >= 320 && width <= 2000) widths.push(width);
  };
  for (const [, kind, amount, unit] of query.matchAll(
    /(min|max)-width\s*:\s*([\d.]+)(px|em|rem)/g,
  ))
    add(amount!, unit!, kind === "max");
  for (const [, sign, amount, unit] of query.matchAll(
    /width\s*([<>]=?)\s*([\d.]+)(px|em|rem)/g,
  ))
    add(amount!, unit!, sign === "<=");
  for (const [, amount, unit, sign] of query.matchAll(
    /([\d.]+)(px|em|rem)\s*([<>]=?)\s*width/g,
  ))
    add(amount!, unit!, sign === ">=");
  return widths;
}

export function readCss(css: string): CssFacts {
  const source = css.slice(0, 3_000_000);
  const widths = new Map<number, number>();
  const variables: Record<string, string> = {};
  let variableCount = 0;
  const variableUses = new Map<string, number>();
  const states = new Map<string, CssFacts["states"][number]>();
  const keyframes = new Set<string>();
  let focusStyles = false;
  let reducedMotion = false;
  let containerQueries = false;
  let fluidType = false;

  interface Block {
    prelude: string;
    /** The full selector, with the rules around a nested one. */
    selector: string;
    /** Inside keyframes, a dark scheme or a width query. */
    special: boolean;
    body: string[];
  }
  const stack: Block[] = [];

  const open = (prelude: string) => {
    const parent = stack.at(-1);
    const block: Block = {
      prelude,
      selector: parent?.selector ?? "",
      special: parent?.special ?? false,
      body: [],
    };
    if (prelude.startsWith("@")) {
      const name = /^@(?:-\w+-)?([\w-]+)/.exec(prelude)?.[1];
      if (name === "media") {
        if (prelude.includes("prefers-reduced-motion")) reducedMotion = true;
        for (const width of mediaWidths(prelude))
          widths.set(width, (widths.get(width) ?? 0) + 1);
        if (/width|dark|print|contrast|reduced/.test(prelude))
          block.special = true;
      } else if (name === "container") {
        containerQueries = true;
        block.special = true;
      } else if (name === "keyframes") {
        const title = cssText(prelude.replace(/^\S+\s+/, ""), 40);
        if (/^[\w-]+$/.test(title)) keyframes.add(title);
        block.special = true;
        block.selector = "";
      } else if (!/^(layer|supports|scope|starting-style)$/.test(name ?? ""))
        block.selector = "";
    } else
      block.selector = !block.selector
        ? prelude
        : prelude.includes("&")
          ? prelude.replaceAll("&", block.selector)
          : `${block.selector} ${prelude}`;
    // Nested selector lists multiply.
    if (block.selector.length > 8192) block.selector = "";
    stack.push(block);
  };

  const declare = (text: string) => {
    const block = stack.at(-1);
    const colon = text.indexOf(":");
    if (!block || colon < 1) return;
    const name = text.slice(0, colon).trim();
    const value = text.slice(colon + 1).trim();
    if (!value) return;
    for (const [, used] of value.matchAll(/var\(\s*(--[\w-]+)/g))
      variableUses.set(used!, (variableUses.get(used!) ?? 0) + 1);
    if (
      /^(font-size|font|--[\w-]*(text|font|size|fs|step)[\w-]*)$/.test(name) &&
      /clamp\(|\dvw/.test(value)
    )
      fluidType = true;
    if (!block.selector) return;
    if (name.startsWith("--")) {
      if (
        !block.special &&
        !name.startsWith("--tw-") &&
        variableCount < 1500 &&
        !Object.hasOwn(variables, name) &&
        splitCss(block.selector).some((part) => rootSelector.test(part))
      ) {
        const kept = cssText(value, 200);
        if (kept) {
          variables[name] = kept;
          variableCount++;
        }
      }
      if (name.startsWith("--tw-")) return;
    }
    block.body.push(`${name}: ${value.replace(/\s*!important$/, "")}`);
  };

  const close = () => {
    const block = stack.pop();
    if (!block?.selector || !block.body.length) return;
    const found = new Map<string, string>();
    for (const part of splitCss(block.selector)) {
      const state =
        /(?<!\\):(hover|focus-visible|focus-within|focus|active|disabled)(?![\w-])/.exec(
          part,
        )?.[1];
      if (state && !foreign.test(part) && !found.has(state))
        found.set(state, part);
    }
    if (!found.size) return;
    const body = block.body.join("; ");
    for (const [state, selector] of found) {
      if (
        state.startsWith("focus") &&
        (/box-shadow|border|background|text-decoration/.test(body) ||
          /outline[\w-]*:\s*(?!none|0\b|0px|transparent)/.test(body))
      )
        focusStyles = true;
      if (
        states.size >= 600 ||
        state === "focus-within" ||
        // These react to another element, so they describe no single control.
        /\b(group|peer)\b|:has\(/.test(selector)
      )
        continue;
      const declarations = cssText(body, 400);
      const name = cssText(selector, 100);
      if (declarations && name && !/url\(/i.test(declarations))
        states.set(`${state}|${declarations}`, {
          state,
          selector: name,
          declarations,
        });
    }
  };

  let start = 0;
  let text = "";
  const take = (end: number) => {
    const found = (text + source.slice(start, end)).trim();
    text = "";
    start = end + 1;
    return found;
  };
  for (let index = 0; index < source.length; index++) {
    const char = source[index]!;
    if (char === "\\") index++;
    else if (char === "/" && source[index + 1] === "*") {
      text += source.slice(start, index);
      const end = source.indexOf("*/", index + 2);
      index = end < 0 ? source.length : end + 1;
      start = index + 1;
    } else if (char === '"' || char === "'") {
      // An unclosed quote ends at the line, as browsers read it.
      for (index++; index < source.length; index++) {
        if (source[index] === "\\") index++;
        else if (source[index] === char || source[index] === "\n") break;
      }
    } else if (char === "(" && /url$/i.test(source.slice(index - 3, index))) {
      const quoted = /^\(\s*["']/.test(source.slice(index, index + 8));
      if (!quoted) {
        const end = source.indexOf(")", index);
        if (end > 0) index = end;
      }
    } else if (char === "{") open(take(index).slice(-4096));
    else if (char === "}") {
      declare(take(index));
      close();
    } else if (char === ";") declare(take(index));
  }

  // Keep the breakpoints the stylesheet leans on most.
  const breakpoints = [...widths]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, 6)
    .map(([width]) => width)
    .sort((a, b) => a - b);
  return {
    breakpoints,
    variables,
    variableUses,
    states: [...states.values()],
    keyframes: [...keyframes],
    focusStyles,
    reducedMotion,
    fluidType,
    containerQueries,
  };
}
