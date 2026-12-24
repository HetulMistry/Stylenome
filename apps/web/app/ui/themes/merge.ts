/**
 * "Merge conflict" theme switch.
 *
 * The viewport is cut into horizontal strips (lines of a file). The new theme is
 * woven in strip by strip, alternating from the left (`<<<<<<< old`) and the
 * right (`>>>>>>> new`), each strip led by a glowing edge and a git conflict
 * marker. When every line is resolved a `✓ 0 conflicts` verdict lands.
 * Built on the View Transitions API: the new page is revealed through an animated
 * multi-rect clip-path, everything else is a live overlay.
 */
import type { CinemaSide } from "./cinema";
import { clamp, ease, el, MONO, mount, OPTS, overlay, pseudo } from "./effects";
import { fxMs } from "./speed";

const BASE_TOTAL = 1500; // ms for the whole effect (including the verdict hold)
const ACTIVE = 0.8; // fraction of TOTAL spent weaving; the rest holds the verdict
const SAMPLES = 54;

export function playThemeMerge(
  mutate: () => void,
  from: CinemaSide,
  to: CinemaSide,
) {
  const TOTAL = fxMs(BASE_TOTAL);

  const W = window.innerWidth;
  const H = window.innerHeight;
  const N = Math.max(8, Math.round(H / 46));
  const rowH = H / N;
  const dur = 0.55;
  const stagger = (1 - dur) / (N - 1);
  const accent = to.accent;

  const progress = (i: number, t: number) => {
    const tt = clamp(t / ACTIVE);
    return ease(clamp((tt - i * stagger) / dur));
  };

  const fx = overlay();

  const edges: HTMLDivElement[] = [];
  for (let i = 0; i < N; i++) {
    const fromLeft = i % 2 === 0;
    const wrap = el({
      position: "absolute",
      top: `${i * rowH}px`,
      left: "0",
      width: "0",
      height: `${rowH}px`,
      opacity: "0",
      willChange: "transform",
    });
    wrap.append(
      el({
        position: "absolute",
        top: "0",
        bottom: "0",
        left: "-1px",
        width: "2px",
        background: "#fff",
        boxShadow: `0 0 8px 1px #fff, 0 0 26px 5px ${accent}, 0 0 70px 14px ${accent}66`,
      }),
    );
    const isDivider = i % 4 === 3;
    const label = el(
      {
        position: "absolute",
        top: "50%",
        transform: "translateY(-50%)",
        [fromLeft ? "left" : "right"]: "12px",
        padding: "2px 7px",
        borderRadius: "3px",
        background: "rgba(0,0,0,0.62)",
        font: `600 10px/14px ${MONO}`,
        whiteSpace: "pre",
        color: isDivider ? "#94a3b8" : fromLeft ? "#f87171" : "#4ade80",
      } as Partial<CSSStyleDeclaration>,
      isDivider
        ? "======="
        : fromLeft
          ? `<<<<<<< ${from.name}`
          : `>>>>>>> ${to.name}`,
    );
    wrap.append(label);
    fx.append(wrap);
    edges.push(wrap);
  }

  const verdict = el(
    {
      position: "absolute",
      left: "50%",
      top: "50%",
      transform: "translate(-50%, -50%)",
      padding: "12px 20px",
      borderRadius: "10px",
      border: `1px solid ${accent}88`,
      background: "rgba(6,8,12,0.9)",
      boxShadow: `0 0 60px -6px ${accent}`,
      font: `600 14px/20px ${MONO}`,
      color: "#e5e7eb",
      whiteSpace: "pre",
      opacity: "0",
    },
    `✓ 0 conflicts  ·  merged theme/${to.name} → main`,
  );
  fx.append(verdict);

  const rects = (t: number) => {
    let d = "";
    for (let i = 0; i < N; i++) {
      const w = progress(i, t) * W;
      const x = i % 2 === 0 ? 0 : W - w;
      d += `M${x.toFixed(1)} ${(i * rowH - 0.5).toFixed(1)}h${w.toFixed(1)}v${(rowH + 1).toFixed(1)}h${(-w).toFixed(1)}z`;
    }
    return `path("${d}")`;
  };

  mount(mutate, fx, (root) => {
    const frames: Keyframe[] = [];
    for (let s = 0; s <= SAMPLES; s++) {
      const t = s / SAMPLES;
      frames.push({ clipPath: rects(t), offset: t });
    }
    const opts = OPTS(TOTAL);
    pseudo(root, "new", frames, TOTAL);
    root.animate(
      {
        filter: ["brightness(1)", "brightness(0.82)"],
        offset: [0, ACTIVE],
      },
      {
        ...opts,
        easing: "ease-in",
        pseudoElement: "::view-transition-old(root)",
      },
    );

    edges.forEach((wrap, i) => {
      const left = i % 2 === 0;
      const kf: Keyframe[] = [];
      for (let s = 0; s <= SAMPLES; s++) {
        const t = s / SAMPLES;
        const p = progress(i, t);
        const x = left ? p * W : W - p * W;
        kf.push({
          transform: `translateX(${x.toFixed(1)}px)`,
          opacity: p > 0.002 && p < 0.998 ? 1 : 0,
          offset: t,
        });
      }
      wrap.animate(kf, opts);
    });

    verdict.animate(
      {
        opacity: [0, 0, 1, 1, 0],
        transform: [
          "translate(-50%, -50%) scale(0.9)",
          "translate(-50%, -50%) scale(0.9)",
          "translate(-50%, -50%) scale(1)",
          "translate(-50%, -50%) scale(1)",
          "translate(-50%, -50%) scale(1.02)",
        ],
        offset: [0, ACTIVE - 0.03, ACTIVE + 0.04, 0.96, 1],
      },
      { ...opts, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
    );
  });
}
