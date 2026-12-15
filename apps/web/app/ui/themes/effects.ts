/**
 * Extra theme-switch transitions, all built on the View Transitions API:
 * the old/new page snapshots are animated through pseudo-elements while a live
 * overlay (`view-transition-name: theme-fx`) draws the effect on top.
 *
 *  - crt     CRT power-off → boot log → power-on
 *  - glitch  corrupted scan-line tearing with RGB bars
 *  - warp    hyperspace jump with radial star streaks
 *  - matrix  code-rain columns that "type" the new theme in
 */
import type { CinemaSide } from "./cinema";
import { fxMs } from "./speed";

type VT = { ready: Promise<void>; finished: Promise<void> };

const MONO = "'JetBrains Mono', ui-monospace, monospace";
let busy = false;

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ease = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(arr: readonly T[]) =>
  arr[Math.floor(Math.random() * arr.length)]!;

function el(css: Partial<CSSStyleDeclaration>, text?: string): HTMLDivElement {
  const d = document.createElement("div");
  Object.assign(d.style, css);
  if (text) d.textContent = text;
  return d;
}

function overlay() {
  return el({
    position: "fixed",
    inset: "0",
    zIndex: "2147483000",
    pointerEvents: "none",
    overflow: "hidden",
  });
}

function mount(
  mutate: () => void,
  fx: HTMLElement,
  play: (root: HTMLElement) => void,
) {
  if (busy) {
    mutate();
    return;
  }
  busy = true;
  fx.style.setProperty("view-transition-name", "theme-fx");
  fx.setAttribute("aria-hidden", "true");
  const doc = document as Document & {
    startViewTransition: (cb: () => void) => VT;
  };
  const t = doc.startViewTransition(() => {
    document.body.append(fx);
    mutate();
  });
  t.ready.then(() => play(document.documentElement)).catch(() => {});
  t.finished.finally(() => {
    fx.remove();
    busy = false;
  });
}

function pseudo(
  root: HTMLElement,
  which: "new" | "old",
  frames: Keyframe[],
  duration: number,
) {
  return root.animate(frames, {
    duration,
    easing: "linear",
    fill: "both",
    pseudoElement: `::view-transition-${which}(root)`,
  });
}

const OPTS = (duration: number): KeyframeAnimationOptions => ({
  duration,
  easing: "linear",
  fill: "both",
});

/* ------------------------------------------------------------------------------------ */
/* CRT                                                                                  */
/* ------------------------------------------------------------------------------------ */

export function playCrt(mutate: () => void, from: CinemaSide, to: CinemaSide) {
  const T = fxMs(1700);
  const fx = overlay();
  const black = el({
    position: "absolute",
    inset: "0",
    background: "#000",
    opacity: "0",
  });
  const log = el({
    position: "absolute",
    left: "clamp(16px, 4vw, 48px)",
    top: "clamp(16px, 7vh, 64px)",
    font: `600 13px/22px ${MONO}`,
    color: "#4ade80",
    whiteSpace: "pre",
    textShadow: "0 0 8px #4ade80aa",
  });
  const rows = [
    `BIOS v2.6 · theme.sys`,
    `[ OK ] unloading ${from.name}`,
    `[ OK ] mounting  ${to.name}`,
    `[ OK ] repaint --force`,
    `▮ boot`,
  ].map((t) => {
    const r = el({ opacity: "0" }, t);
    log.append(r);
    return r;
  });
  black.append(log);
  const scan = el({
    position: "absolute",
    inset: "0",
    background:
      "repeating-linear-gradient(0deg, rgba(0,0,0,0.22) 0 1px, transparent 1px 3px)",
    opacity: "0",
  });
  fx.append(black, scan);

  mount(mutate, fx, (root) => {
    pseudo(
      root,
      "old",
      [
        {
          transform: "scale(1, 1)",
          filter: "brightness(1)",
          opacity: 1,
          offset: 0,
          easing: "cubic-bezier(0.7, 0, 0.9, 0.4)",
        },
        {
          transform: "scale(1, 0.006)",
          filter: "brightness(3)",
          opacity: 1,
          offset: 0.28,
          easing: "ease-in",
        },
        {
          transform: "scale(0, 0.006)",
          filter: "brightness(6)",
          opacity: 1,
          offset: 0.38,
        },
        {
          transform: "scale(0, 0.006)",
          filter: "brightness(6)",
          opacity: 0,
          offset: 0.39,
        },
        { opacity: 0, offset: 1 },
      ],
      T,
    );
    pseudo(
      root,
      "new",
      [
        {
          clipPath: "inset(50% 50% 50% 50%)",
          filter: "brightness(4)",
          offset: 0,
        },
        {
          clipPath: "inset(50% 50% 50% 50%)",
          filter: "brightness(4)",
          offset: 0.62,
          easing: "ease-out",
        },
        {
          clipPath: "inset(49.6% 0% 49.6% 0%)",
          filter: "brightness(4)",
          offset: 0.7,
          easing: "ease-in-out",
        },
        {
          clipPath: "inset(0% 0% 0% 0%)",
          filter: "brightness(1.7)",
          offset: 0.86,
          easing: "ease-out",
        },
        { clipPath: "inset(0% 0% 0% 0%)", filter: "brightness(1)", offset: 1 },
      ],
      T,
    );
    black.animate(
      [
        { opacity: 0, offset: 0 },
        { opacity: 0, offset: 0.385 },
        { opacity: 1, offset: 0.39 },
        { opacity: 1, offset: 0.62 },
        { opacity: 0, offset: 0.625 },
        { opacity: 0, offset: 1 },
      ],
      OPTS(T),
    );
    rows.forEach((r, i) =>
      r.animate(
        [
          { opacity: 0, offset: 0 },
          { opacity: 0, offset: 0.4 + i * 0.04 },
          { opacity: 1, offset: 0.41 + i * 0.04 },
          { opacity: 1, offset: 1 },
        ],
        OPTS(T),
      ),
    );
    scan.animate(
      [
        { opacity: 0, offset: 0 },
        { opacity: 0, offset: 0.62 },
        { opacity: 0.55, offset: 0.8 },
        { opacity: 0, offset: 1 },
      ],
      OPTS(T),
    );
  });
}

/* ------------------------------------------------------------------------------------ */
/* Glitch                                                                               */
/* ------------------------------------------------------------------------------------ */

export function playGlitch(
  mutate: () => void,
  _from: CinemaSide,
  to: CinemaSide,
) {
  const T = fxMs(1100);
  const F = 22;
  const ROWS = 16;
  const W = window.innerWidth;
  const H = window.innerHeight;
  const rowH = H / ROWS;
  const fx = overlay();

  const colors = ["#22d3ee", "#f472b6", to.accent, "#ffffff"];
  const bars: [HTMLDivElement, Keyframe[]][] = [];
  for (let b = 0; b < 9; b++) {
    const bar = el({
      position: "absolute",
      left: "0",
      width: "100%",
      top: `${rnd(0, H - 40)}px`,
      height: `${rnd(4, 38)}px`,
      background: pick(colors),
      mixBlendMode: "screen",
      opacity: "0",
    });
    const kf: Keyframe[] = [];
    for (let f = 0; f <= F; f++) {
      kf.push({
        opacity: f > F - 3 ? 0 : Math.random() < 0.38 ? rnd(0.35, 0.9) : 0,
        transform: `translateX(${rnd(-60, 60)}px)`,
        offset: f / F,
        easing: "steps(1, end)",
      });
    }
    bars.push([bar, kf]);
    fx.append(bar);
  }
  const msg = el(
    {
      position: "absolute",
      left: "50%",
      top: "50%",
      transform: "translate(-50%, -50%)",
      font: `700 clamp(14px, 3vw, 26px)/1 ${MONO}`,
      letterSpacing: "0.3em",
      color: to.accent,
      textShadow: `2px 0 #f472b6, -2px 0 #22d3ee`,
      whiteSpace: "pre",
      opacity: "0",
    },
    "▓▒░ THEME.SYS REPAIRING ░▒▓",
  );
  fx.append(msg);

  mount(mutate, fx, (root) => {
    const newF: Keyframe[] = [];
    const oldF: Keyframe[] = [];
    for (let f = 0; f <= F; f++) {
      const t = f / F;
      const prob = Math.min(1, t ** 1.5 * 1.15);
      let d = "";
      if (f === F) d = `M0 0H${W}V${H}H0Z`;
      else {
        for (let r = 0; r < ROWS; r++) {
          if (Math.random() < prob)
            d += `M0 ${(r * rowH - 0.5).toFixed(1)}H${W}v${(rowH + 1).toFixed(1)}H0Z`;
        }
      }
      if (!d) d = "M0 0h0v0z";
      const j = 1 - t;
      newF.push({
        clipPath: `path("${d}")`,
        transform: `translateX(${(rnd(-1, 1) * 38 * j).toFixed(1)}px)`,
        filter:
          f === F
            ? "none"
            : `hue-rotate(${rnd(-80, 80).toFixed(0)}deg) saturate(${rnd(1, 2.6).toFixed(2)})`,
        offset: t,
        easing: "steps(1, end)",
      });
      oldF.push({
        transform: `translateX(${rnd(-28, 28).toFixed(1)}px) skewX(${rnd(-4, 4).toFixed(1)}deg)`,
        filter: `hue-rotate(${rnd(-120, 120).toFixed(0)}deg) contrast(${rnd(1, 1.6).toFixed(2)}) saturate(${rnd(1, 3).toFixed(1)})`,
        offset: t,
        easing: "steps(1, end)",
      });
    }
    pseudo(root, "new", newF, T);
    pseudo(root, "old", oldF, T);
    for (const [bar, kf] of bars) bar.animate(kf, OPTS(T));
    const flicker: Keyframe[] = [];
    for (let f = 0; f <= F; f++) {
      flicker.push({
        opacity: f > F - 5 || f < 3 ? 0 : Math.random() < 0.6 ? 1 : 0,
        offset: f / F,
        easing: "steps(1, end)",
      });
    }
    msg.animate(flicker, OPTS(T));
  });
}

/* ------------------------------------------------------------------------------------ */
/* Warp                                                                                 */
/* ------------------------------------------------------------------------------------ */

export function playWarp(
  mutate: () => void,
  _from: CinemaSide,
  to: CinemaSide,
) {
  const T = fxMs(1400);
  const W = window.innerWidth;
  const H = window.innerHeight;
  const fx = overlay();
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  Object.assign(canvas.style, {
    position: "absolute",
    inset: "0",
    width: "100%",
    height: "100%",
  });
  const flash = el({
    position: "absolute",
    inset: "0",
    background: `radial-gradient(circle at 50% 50%, #fff 0%, ${to.accent}aa 22%, transparent 60%)`,
    opacity: "0",
  });
  fx.append(canvas, flash);

  const stars = Array.from({ length: 280 }, () => ({
    a: Math.random() * Math.PI * 2,
    r0: Math.random(),
    s: rnd(0.5, 1.6),
    c: Math.random() < 0.35 ? to.accent : "#ffffff",
  }));

  mount(mutate, fx, (root) => {
    pseudo(
      root,
      "old",
      [
        {
          transform: "scale(1)",
          filter: "blur(0px) brightness(1)",
          opacity: 1,
          offset: 0,
          easing: "cubic-bezier(0.55, 0, 0.9, 0.5)",
        },
        {
          transform: "scale(2.8)",
          filter: "blur(14px) brightness(2.4)",
          opacity: 0,
          offset: 0.55,
        },
        { opacity: 0, offset: 1 },
      ],
      T,
    );
    pseudo(
      root,
      "new",
      [
        {
          transform: "scale(0.5)",
          filter: "blur(16px) brightness(2.2)",
          opacity: 0,
          offset: 0,
        },
        {
          transform: "scale(0.5)",
          filter: "blur(16px) brightness(2.2)",
          opacity: 0,
          offset: 0.4,
          easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
        },
        {
          transform: "scale(1)",
          filter: "blur(0px) brightness(1)",
          opacity: 1,
          offset: 1,
        },
      ],
      T,
    );
    flash.animate(
      [
        { opacity: 0, offset: 0 },
        { opacity: 0, offset: 0.38, easing: "ease-in" },
        { opacity: 1, offset: 0.5, easing: "ease-out" },
        { opacity: 0, offset: 0.78 },
        { opacity: 0, offset: 1 },
      ],
      OPTS(T),
    );

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const cx = W / 2;
    const cy = H / 2;
    const maxR = Math.hypot(cx, cy);
    const t0 = performance.now();
    const frame = (now: number) => {
      const k = (now - t0) / T;
      ctx.clearRect(0, 0, W, H);
      if (k > 1) return;
      const inten = Math.sin(Math.PI * Math.min(1, k / 0.9)) ** 1.6;
      ctx.lineCap = "round";
      for (const s of stars) {
        const d = ((s.r0 + k * s.s * 1.8) % 1) ** 1.6 * maxR;
        const len = 2 + inten * maxR * 0.3 * s.s;
        const cos = Math.cos(s.a);
        const sin = Math.sin(s.a);
        ctx.globalAlpha = 0.25 + 0.75 * inten;
        ctx.strokeStyle = s.c;
        ctx.lineWidth = 1 + inten * 1.8;
        ctx.beginPath();
        ctx.moveTo(
          cx + cos * Math.max(0, d - len),
          cy + sin * Math.max(0, d - len),
        );
        ctx.lineTo(cx + cos * d, cy + sin * d);
        ctx.stroke();
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

/* ------------------------------------------------------------------------------------ */
/* Matrix                                                                               */
/* ------------------------------------------------------------------------------------ */

export function playMatrix(
  mutate: () => void,
  _from: CinemaSide,
  to: CinemaSide,
) {
  const T = fxMs(1800);
  const SAMPLES = 54;
  const COL = 22;
  const TAIL = 9;
  const LINE = 16;
  const W = window.innerWidth;
  const H = window.innerHeight;
  const C = Math.ceil(W / COL);
  const dur = 0.5;
  const delays = Array.from({ length: C }, () => Math.random() * 0.5);
  const progress = (c: number, t: number) =>
    ease(clamp((t - delays[c]!) / dur));
  const glyphs = "01アイウエオカキクケコサシスセソ{}<>/;=+*";
  const fx = overlay();

  const heads: HTMLDivElement[] = [];
  for (let c = 0; c < C; c++) {
    const col = el({
      position: "absolute",
      top: "0",
      left: `${c * COL}px`,
      width: `${COL}px`,
      textAlign: "center",
      font: `700 15px/${LINE}px ${MONO}`,
      opacity: "0",
      willChange: "transform",
    });
    for (let i = 0; i < TAIL; i++) {
      const head = i === TAIL - 1;
      col.append(
        el(
          {
            color: head ? "#fff" : to.accent,
            opacity: head ? "1" : String(((i + 1) / TAIL) ** 1.6),
            textShadow: head
              ? `0 0 10px #fff, 0 0 22px ${to.accent}`
              : `0 0 6px ${to.accent}`,
          },
          glyphs[Math.floor(Math.random() * glyphs.length)],
        ),
      );
    }
    heads.push(col);
    fx.append(col);
  }

  mount(mutate, fx, (root) => {
    const frames: Keyframe[] = [];
    for (let s = 0; s <= SAMPLES; s++) {
      const t = s / SAMPLES;
      let d = "";
      for (let c = 0; c < C; c++) {
        const h = progress(c, t) * H;
        d += `M${c * COL} 0h${COL + 1}v${h.toFixed(1)}h${-(COL + 1)}z`;
      }
      frames.push({ clipPath: `path("${d || "M0 0h0v0z"}")`, offset: t });
    }
    pseudo(root, "new", frames, T);
    pseudo(
      root,
      "old",
      [
        { filter: "brightness(1)", offset: 0, easing: "ease-in" },
        { filter: "brightness(0.45)", offset: 1 },
      ],
      T,
    );
    heads.forEach((col, c) => {
      const kf: Keyframe[] = [];
      for (let s = 0; s <= SAMPLES; s++) {
        const t = s / SAMPLES;
        const p = progress(c, t);
        kf.push({
          transform: `translateY(${(p * H - TAIL * LINE).toFixed(1)}px)`,
          opacity: p > 0.002 && p < 0.998 ? 1 : 0,
          offset: t,
        });
      }
      col.animate(kf, OPTS(T));
    });
  });
}
