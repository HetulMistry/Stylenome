/** Presses Tab like a keyboard user and notes what shows where the focus is. */
import type { FocusAudit } from "@stylenome/dna";
import type { Page } from "./visit.js";

const maxStops = 30;
const budget = 12_000;

/** Runs in the page. Compares each control with how it looked without focus. */
function prepare() {
  const properties = [
    "box-shadow",
    "background-color",
    "border-color",
    "border-width",
    "color",
    "text-decoration-line",
    "opacity",
    "transform",
    "clip-path",
    "top",
    "left",
  ];
  const outline = (style: CSSStyleDeclaration) =>
    style.outlineStyle === "none" ||
    !parseFloat(style.outlineWidth) ||
    /, 0\)$|^transparent$/.test(style.outlineColor)
      ? "none"
      : `${style.outlineWidth} ${style.outlineStyle} ${style.outlineColor}`;
  const look = (element: Element) => {
    const style = getComputedStyle(element);
    return [
      ["outline", outline(style)],
      ...properties.map((name) => [name, style.getPropertyValue(name)]),
    ] as [string, string][];
  };
  const name = (element: Element) => {
    const plain = (text: string) => /^[a-z_][\w-]{0,40}$/i.test(text);
    return plain(element.id)
      ? `${element.localName}#${element.id}`
      : [
          element.localName,
          ...Array.from(element.classList).filter(plain).slice(0, 2),
        ].join(".");
  };
  const before = new Map<Element, [string, string][]>();
  for (const element of Array.from(
    document.querySelectorAll(
      "a[href],button,input,select,textarea,summary,[tabindex]",
    ),
  ).slice(0, 600))
    // A ring is often drawn around the control's wrapper.
    for (const part of [element, element.parentElement])
      if (part && !before.has(part)) before.set(part, look(part));
  const seen = new Set<Element>();
  return () => {
    const element = document.activeElement;
    if (!element || element === document.body || seen.has(element)) return null;
    seen.add(element);
    // A frame or a component created later has nothing to be compared with.
    if (!before.has(element) || element.shadowRoot) return { unknown: true };
    for (const part of [element, element.parentElement!]) {
      const old = before.get(part);
      const changed = look(part).find(
        ([, value], i) => old && value !== old[i]![1] && value !== "none",
      );
      if (changed)
        return {
          selector: name(element),
          indicator: `${changed[0]}: ${changed[1]}`.slice(0, 160),
        };
    }
    return { selector: name(element), indicator: "" };
  };
}

export async function auditFocus(page: Page): Promise<FocusAudit | null> {
  const end = Date.now() + budget;
  await page.evaluate(
    `(document.activeElement?.blur?.(), window.__snFocus = (${prepare.toString()})())`,
  );
  const found = new Map<string, string>();
  let stops = 0;
  let visible = 0;
  const missing = new Set<string>();
  for (let i = 0; i < maxStops && Date.now() < end; i++) {
    await page.keyboard.press("Tab");
    // Long enough for a transition to leave its first frame.
    await page.waitForTimeout(60);
    const stop = await page.evaluate<{
      unknown?: true;
      selector: string;
      indicator: string;
    } | null>("window.__snFocus()");
    if (!stop) break;
    if (stop.unknown) continue;
    stops++;
    if (stop.indicator) {
      visible++;
      if (!found.has(stop.selector)) found.set(stop.selector, stop.indicator);
    } else missing.add(stop.selector);
  }
  if (!stops) return null;
  return {
    stops,
    visible,
    samples: [...found]
      .slice(0, 8)
      .map(([selector, indicator]) => ({ selector, indicator })),
    missing: [...missing].slice(0, 12),
  };
}
