import {
  collectPage,
  colorRolesFrom,
  themeEvidence,
  themeTargets,
} from "@stylenome/dna";
import type {
  PageCapture,
  Theme,
  ThemePage,
  ThemeTarget,
} from "@stylenome/dna";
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
async function settle(page: Page) {
  return page.evaluate(() => {
    const transitions: Record<string, string> = {};
    for (const animation of document.getAnimations().slice(0, 1500)) {
      const effect = animation.effect;
      if (animation instanceof CSSTransition) {
        if (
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
  async function sample(name: string, trigger: string) {
    signal.throwIfAborted();
    const transitions = await settle(page);
    const evidence = await page.evaluate(themeEvidence, false);
    const capture = await page.evaluate(collectPage, limit);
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
    const base = result.variants[0];
    if (
      base &&
      JSON.stringify([base.styles, base.colors, base.motion, base.reduced]) ===
        JSON.stringify([
          theme.styles,
          theme.colors,
          theme.motion,
          theme.reduced,
        ])
    )
      return null;
    result.variants.push(theme);
    return capture;
  }
  await sample("Default", "System light preference");
  try {
    await page.emulateMedia({ colorScheme: "dark" });
    const capture = await sample("System dark", "prefers-color-scheme: dark");
    if (
      capture &&
      JSON.stringify(result.variants[0]!.colors.map((c) => c.hex)) !==
        JSON.stringify(result.variants[1]!.colors.map((c) => c.hex))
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
      await sample(
        value,
        element +
          (attribute === "class"
            ? "." + value
            : "[" + attribute + '="' + value + '"]'),
      );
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
