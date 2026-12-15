/**
 * Cinematic theme switch: a slanted "git diff" beam sweeps across the screen.
 * Behind it the new theme is revealed (green `+` lines); ahead of it the old
 * theme is still dimmed (red `-` lines). Full-bleed, no bars or cropping.
 * Built on the View Transitions API.
 */

import { fxMs } from "./speed";

export interface CinemaSide {
  mode: "dark" | "light";
  name: string;
  bg: string;
  accent: string;
}

const BASE_DURATION = 1000;
const BASE_DELAY = 140;
const SKEW_DEG = 12;
const EASE = "cubic-bezier(0.65, 0, 0.35, 1)";

let running = false;

function diffLines(side: CinemaSide, sign: "+" | "-"): string {
  const rows = [
    `--background: ${side.bg};`,
    `--accent: ${side.accent};`,
    `color-scheme: ${side.mode};`,
    `theme.apply("${side.name}")`,
    `contrast: AA ✓`,
    `paint: ${side.bg.toUpperCase()}`,
    `hydrate(theme/${side.mode})`,
    `build ok · 0 errors`,
  ];
  const out: string[] = [];
  for (let i = 0; i < 90; i++)
    out.push(`${sign} ${rows[(i * 5 + (i >> 2)) % rows.length]}`);
  return out.join("\n");
}

function el(css: Partial<CSSStyleDeclaration>, text?: string): HTMLDivElement {
  const d = document.createElement("div");
  Object.assign(d.style, css);
  if (text) d.textContent = text;
  return d;
}

export function playThemeCinema(
  mutate: () => void,
  from: CinemaSide,
  to: CinemaSide,
  ltr: boolean,
) {
  const doc = document as Document & {
    startViewTransition: (cb: () => void) => {
      ready: Promise<void>;
      finished: Promise<void>;
    };
  };
  const DURATION = fxMs(BASE_DURATION);
  const DELAY = fxMs(BASE_DELAY);
  if (running) {
    mutate();
    return;
  }
  running = true;

  const W = window.innerWidth;
  const H = window.innerHeight;
  const tan = Math.tan((SKEW_DEG * Math.PI) / 180);
  const s = (H * tan) / 2;
  const p0 = ltr ? -s - 6 : W + s + 6;
  const p1 = ltr ? W + s + 6 : -s - 6;
  const poly = (p: number) =>
    ltr
      ? `polygon(0px 0px, ${p + s}px 0px, ${p - s}px ${H}px, 0px ${H}px)`
      : `polygon(${p + s}px 0px, ${W}px 0px, ${W}px ${H}px, ${p - s}px ${H}px)`;
  const accent = to.accent;

  /* ----------------------------------- overlay ------------------------------------ */
  const fx = el({
    position: "fixed",
    inset: "0",
    zIndex: "2147483000",
    pointerEvents: "none",
    overflow: "hidden",
  });
  fx.style.setProperty("view-transition-name", "theme-fx");
  fx.setAttribute("aria-hidden", "true");

  // Beam wrapper: zero-width, skewed, translated along X.
  const beam = el({
    position: "absolute",
    top: "0",
    left: "0",
    width: "0",
    height: "100%",
    transform: `translateX(${p0}px) skewX(${-SKEW_DEG}deg)`,
    willChange: "transform",
  });

  beam.append(
    el({
      position: "absolute",
      top: "0",
      bottom: "0",
      left: "-110px",
      width: "220px",
      background: `linear-gradient(90deg, transparent, ${accent}40 50%, transparent)`,
      mixBlendMode: "screen",
    }),
    el({
      position: "absolute",
      top: "0",
      bottom: "0",
      left: "-4px",
      width: "2px",
      background: "#22d3ee",
      mixBlendMode: "screen",
      opacity: "0.9",
    }),
    el({
      position: "absolute",
      top: "0",
      bottom: "0",
      left: "3px",
      width: "2px",
      background: "#f472b6",
      mixBlendMode: "screen",
      opacity: "0.9",
    }),
    el({
      position: "absolute",
      top: "0",
      bottom: "0",
      left: "-1px",
      width: "3px",
      background: "#fff",
      boxShadow: `0 0 10px 2px #fff, 0 0 36px 8px ${accent}, 0 0 120px 30px ${accent}88`,
    }),
  );

  const column = (side: CinemaSide, sign: "+" | "-", behind: boolean) => {
    const toLeft = behind === ltr; // behind of an LTR sweep lives on the left
    const wrap = el({
      position: "absolute",
      top: "0",
      bottom: "0",
      width: "300px",
      overflow: "hidden",
      [toLeft ? "right" : "left"]: "8px",
      textAlign: toLeft ? "right" : "left",
      font: "11px/1.55 'JetBrains Mono', ui-monospace, monospace",
      whiteSpace: "pre",
      color: sign === "+" ? "#4ade80" : "#f87171",
      opacity: sign === "+" ? "0.75" : "0.5",
      webkitMaskImage: `linear-gradient(${toLeft ? "to left" : "to right"}, #000, transparent)`,
      maskImage: `linear-gradient(${toLeft ? "to left" : "to right"}, #000, transparent)`,
    } as Partial<CSSStyleDeclaration>);
    const inner = el(
      { padding: "0 6px", willChange: "transform" },
      diffLines(side, sign),
    );
    inner.animate(
      { transform: ["translateY(0)", "translateY(-45%)"] },
      { duration: DURATION + DELAY, easing: "linear", fill: "both" },
    );
    wrap.append(inner);
    return wrap;
  };
  beam.append(column(to, "+", true), column(from, "-", false));

  fx.append(beam);

  /* ----------------------------------- transition --------------------------------- */
  const transition = doc.startViewTransition(() => {
    document.body.append(fx);
    mutate();
  });

  const opts = (
    duration = DURATION,
    delay = DELAY,
  ): KeyframeAnimationOptions => ({
    duration,
    delay,
    easing: EASE,
    fill: "both",
  });

  transition.ready
    .then(() => {
      const root = document.documentElement;
      // New theme revealed behind the beam.
      root.animate(
        { clipPath: [poly(p0), poly(p1)] },
        { ...opts(), pseudoElement: "::view-transition-new(root)" },
      );
      // Old theme dims slightly as the beam approaches (no zoom, blur or cropping).
      root.animate(
        { filter: ["brightness(1)", "brightness(0.8)"] },
        {
          ...opts(),
          easing: "ease-in",
          pseudoElement: "::view-transition-old(root)",
        },
      );
      beam.animate(
        {
          transform: [
            `translateX(${p0}px) skewX(${-SKEW_DEG}deg)`,
            `translateX(${p1}px) skewX(${-SKEW_DEG}deg)`,
          ],
        },
        opts(),
      );
    })
    .catch(() => {
      /* transition skipped */
    });

  transition.finished.finally(() => {
    fx.remove();
    running = false;
  });
}
