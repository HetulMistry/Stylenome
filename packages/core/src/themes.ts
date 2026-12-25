import {
  colorRolesFrom,
  contrast,
  themeEvidence,
  themeTargets,
} from "@stylenome/dna";
import type {
  PageCapture,
  Theme,
  ThemePage,
  ThemeTarget,
} from "@stylenome/dna";
import { capturePage } from "./visit.js";
import type { Page } from "./visit.js";

async function switchTarget(
  page: Page,
  target: ThemeTarget,
  targets: ThemeTarget[],
) {
  return page.evaluate(
    ({ target, targets }) => {
      const node = document.querySelector(target.element)!;
      const previous = node.getAttribute(target.attribute);
      if (target.attribute === "class") {
        for (const other of targets)
          if (other.attribute === "class" && other.element === target.element)
            node.classList.remove(other.value);
        node.classList.add(target.value);
      } else node.setAttribute(target.attribute, target.value);
      return previous;
    },
    { target, targets },
  );
}

// Settle transitions before sampling instead of assuming a fixed theme duration.
// Ending one can start others in elements that inherit from it, and a site's own
// script may react to the switch a moment later, so look until a frame is quiet.
async function settle(page: Page) {
  return page.evaluate(async () => {
    const transitions: Record<string, string> = {};
    for (let round = 0, quiet = 0; round < 12 && quiet < 2; round++) {
      const first = !Object.keys(transitions).length;
      quiet++;
      for (const animation of document.getAnimations().slice(0, 1500)) {
        const effect = animation.effect;
        if (animation instanceof CSSTransition) {
          quiet = 0;
          if (
            first &&
            effect instanceof KeyframeEffect &&
            effect.target &&
            Object.keys(transitions).length < 20
          ) {
            const property = animation.transitionProperty;
            const key = property.replace(/-([a-z])/g, (_, letter: string) =>
              letter.toUpperCase(),
            );
            const values = effect
              .getKeyframes()
              .map((frame) => frame[key] ?? frame[property]);
            const timing = effect.getTiming();
            const label =
              effect.target.localName +
              Array.from(effect.target.classList)
                .filter((c) => /^[\w-]{1,32}$/.test(c))
                .slice(0, 2)
                .map((c) => "." + c)
                .join("");
            const value =
              values.join(" → ") +
              " · " +
              timing.duration +
              "ms " +
              timing.easing +
              " · delay " +
              timing.delay +
              "ms";
            if (
              values.every((v) => typeof v === "string") &&
              !/url\(/i.test(value)
            )
              transitions[label + " · " + property] = value.slice(0, 240);
          }
          animation.finish();
        } else if (animation.timeline === document.timeline && effect) {
          // Keep a looping animation from looking like a new palette on every probe.
          animation.pause();
          const timing = effect.getComputedTiming();
          const midpoint = (timing.delay ?? 0) + Number(timing.duration) * 0.5;
          if (Number.isFinite(midpoint))
            animation.currentTime = Math.max(0, midpoint);
        }
      }
      // Two frames, or a timeout where the page draws none.
      await new Promise<void>((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => done()));
        setTimeout(done, 100);
      });
    }
    return transitions;
  });
}

export async function readThemes(
  page: Page,
  path: string,
  css: string,
  limit: number,
  signal: AbortSignal,
) {
  const targets = themeTargets(css);
  const result: ThemePage = { path, variants: [], notes: [] };
  let dark: PageCapture | null = null;
  if (targets.length > 12)
    result.notes.push("Only the first 12 named switches were tested.");
  let base: number | undefined;
  async function sample(name: string, trigger: string) {
    signal.throwIfAborted();
    const transitions = await settle(page);
    const evidence = await page.evaluate(themeEvidence, false);
    const capture = await capturePage(page, limit);
    let reduced;
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await settle(page);
      reduced = await page.evaluate(themeEvidence, true);
    } finally {
      await page.emulateMedia({ reducedMotion: "no-preference" });
    }
    const theme: Theme = {
      name,
      trigger,
      colors: colorRolesFrom(capture.elements),
      ...evidence,
      reduced: reduced.motion,
      transitions: result.variants.length ? transitions : {},
      truncated: evidence.truncated || reduced.truncated,
    };
    const look = ({ styles, colors, motion, reduced }: Theme) =>
      JSON.stringify([
        // A variable that changes nothing on the page is not a theme.
        Object.entries(styles).filter(([key]) => !key.includes(" · --")),
        colors.map(({ role, hex }) => [role, hex]),
        motion,
        reduced,
      ]);
    const same = result.variants.find((known) => look(known) === look(theme));
    if (same) {
      // Two switches with one result are one theme.
      const both = `${same.trigger}, ${trigger}`;
      if (same !== result.variants[0] && both.length <= 120)
        same.trigger = both;
      return null;
    }
    base ??= capture.elements.length;
    // A name that hides the page belongs to a component, not to a theme.
    if (capture.elements.length < base * 0.6) return null;
    if (result.variants.some((known) => known.name === name))
      theme.name = trigger.slice(0, 80);
    result.variants.push(theme);
    return capture;
  }
  const background = ({ colors }: Theme) => colors[0]!.hex;
  await sample("Default", "System light preference");
  try {
    await page.emulateMedia({ colorScheme: "dark" });
    const capture = await sample("System dark", "prefers-color-scheme: dark");
    // Some sites only shift a detail, such as the color of a logo.
    if (
      capture &&
      background(result.variants[0]!) !== background(result.variants[1]!)
    )
      dark = capture;
  } finally {
    await page.emulateMedia({ colorScheme: "light" });
  }
  for (const target of targets.slice(0, 12)) {
    signal.throwIfAborted();
    await settle(page);
    const previous = await switchTarget(page, target, targets);
    const { element, attribute, value } = target;
    try {
      const capture = await sample(
        value,
        element +
          (attribute === "class"
            ? "." + value
            : "[" + attribute + '="' + value + '"]'),
      );
      // Many sites switch to dark with a class and ignore the system setting.
      if (
        capture &&
        !dark &&
        /dark|night/i.test(value) &&
        contrast(background(result.variants.at(-1)!), "#ffffff") >
          contrast(background(result.variants[0]!), "#ffffff") * 2
      )
        dark = capture;
    } finally {
      await page.evaluate(
        ({ element, attribute, previous }) => {
          const node = document.querySelector(element)!;
          if (previous === null) node.removeAttribute(attribute);
          else node.setAttribute(attribute, previous);
        },
        { element, attribute, previous },
      );
    }
  }
  return { result, dark };
}
